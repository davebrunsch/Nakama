<?php

declare(strict_types=1);

namespace Nakama\Services;

use Nakama\Database;
use PDO;

final class IsbnService
{
    public static function normalizeIsbn13(string $raw): ?string
    {
        $cleaned = preg_replace('/[^0-9]/', '', $raw) ?? '';
        if (strlen($cleaned) === 13 && (str_starts_with($cleaned, '978') || str_starts_with($cleaned, '979'))) {
            return $cleaned;
        }
        return null;
    }

    /**
     * @return array{seriesTitle: string, volumeNumber: ?int, variant: string}
     */
    public static function parseTitleInfo(string $rawTitle): array
    {
        $lower = mb_strtolower($rawTitle, 'UTF-8');
        $variant = 'CLASSIC';
        if (
            str_contains($lower, 'collector') ||
            str_contains($lower, 'limitée') ||
            str_contains($lower, 'limitee')
        ) {
            $variant = 'COLLECTOR';
        } elseif (
            str_contains($lower, 'perfect') ||
            str_contains($lower, 'prestige') ||
            str_contains($lower, 'deluxe')
        ) {
            $variant = 'PERFECT';
        } elseif (
            str_contains($lower, 'double') ||
            str_contains($lower, 'omnibus')
        ) {
            $variant = 'DOUBLE';
        }

        $volumeNumber = null;
        $seriesTitle = $rawTitle;

        $patterns = [
            '/(?:tome|t\.|vol\.?|volume|#)\s*0*(\d{1,3})\b/iu',
            '/\s+-\s+0*(\d{1,3})\b/u',
            '/\s+0*(\d{1,3})$/u',
        ];

        foreach ($patterns as $regex) {
            if (preg_match($regex, $rawTitle, $m, PREG_OFFSET_CAPTURE)) {
                $numStr = $m[1][0] ?? '';
                $matchByteOffset = $m[0][1] ?? 0;
                if ($numStr !== '') {
                    $num = (int) $numStr;
                    if ($num >= 0 && $num <= 500) {
                        $volumeNumber = $num;
                        $prefix = substr($rawTitle, 0, $matchByteOffset);
                        $cleanedPrefix = preg_replace('/[\s\-:,–]+$/u', '', $prefix) ?? $prefix;
                        $seriesTitle = trim($cleanedPrefix);
                        break;
                    }
                }
            }
        }

        $finalSeries = $seriesTitle !== '' ? $seriesTitle : trim($rawTitle);

        return [
            'seriesTitle' => $finalSeries,
            'volumeNumber' => $volumeNumber,
            'variant' => $variant,
        ];
    }

    /**
     * Resolves an ISBN-13 against MySQL isbn_cache, or queries Google Books,
     * Open Library, and BnF SRU XML concurrently via curl_multi.
     *
     * @return array{
     *   isbn13: string,
     *   title: ?string,
     *   publisher: ?string,
     *   coverUrl: ?string,
     *   detectedSeriesTitle: ?string,
     *   detectedVolumeNumber: ?int,
     *   detectedVariant: string,
     *   source: string
     * }|null
     */
    public static function resolveIsbn13(string $rawIsbn): ?array
    {
        $isbn13 = self::normalizeIsbn13($rawIsbn);
        if ($isbn13 === null) {
            return null;
        }

        $pdo = Database::get();
        if ($pdo !== null) {
            try {
                $stmt = $pdo->prepare('SELECT * FROM isbn_cache WHERE isbn13 = ? LIMIT 1');
                $stmt->execute([$isbn13]);
                $cached = $stmt->fetch(PDO::FETCH_ASSOC);
                if (is_array($cached) && !empty($cached['title'])) {
                    return [
                        'isbn13' => $isbn13,
                        'title' => (string) $cached['title'],
                        'publisher' => $cached['publisher'] !== null ? (string) $cached['publisher'] : null,
                        'coverUrl' => $cached['cover_url'] !== null ? (string) $cached['cover_url'] : null,
                        'detectedSeriesTitle' => $cached['detected_series_title'] !== null
                            ? (string) $cached['detected_series_title']
                            : null,
                        'detectedVolumeNumber' => $cached['detected_volume_number'] !== null
                            ? (int) $cached['detected_volume_number']
                            : null,
                        'detectedVariant' => (string) ($cached['detected_variant'] ?? 'CLASSIC'),
                        'source' => 'cache',
                    ];
                }
            } catch (\Throwable) {
                // Cache read failure shouldn't block lookup
            }
        }

        $responses = self::fetchAllParallel($isbn13);

        $candidates = array_values(array_filter([
            self::parseGoogleBooks($isbn13, $responses['google'] ?? null),
            self::parseOpenLibrary($isbn13, $responses['open_library'] ?? null),
            self::parseBnf($isbn13, $responses['bnf'] ?? null),
        ]));

        $best = $candidates[0] ?? null;
        if ($best !== null) {
            if ($best['coverUrl'] === null) {
                foreach ($candidates as $c) {
                    if ($c['coverUrl'] !== null) {
                        $best['coverUrl'] = $c['coverUrl'];
                        break;
                    }
                }
            }

            if ($pdo !== null) {
                try {
                    $up = $pdo->prepare('
                        INSERT INTO isbn_cache (
                            isbn13, title, publisher, cover_url,
                            detected_series_title, detected_volume_number, detected_variant, source
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                        ON DUPLICATE KEY UPDATE
                            title = VALUES(title),
                            publisher = VALUES(publisher),
                            cover_url = VALUES(cover_url),
                            detected_series_title = VALUES(detected_series_title),
                            detected_volume_number = VALUES(detected_volume_number),
                            detected_variant = VALUES(detected_variant),
                            source = VALUES(source)
                    ');
                    $up->execute([
                        $isbn13,
                        $best['title'] !== null ? mb_substr($best['title'], 0, 255) : null,
                        $best['publisher'] !== null ? mb_substr($best['publisher'], 0, 120) : null,
                        $best['coverUrl'] !== null ? mb_substr($best['coverUrl'], 0, 512) : null,
                        $best['detectedSeriesTitle'] !== null ? mb_substr($best['detectedSeriesTitle'], 0, 255) : null,
                        $best['detectedVolumeNumber'],
                        $best['detectedVariant'],
                        $best['source'],
                    ]);
                } catch (\Throwable) {
                    // Non-blocking cache write
                }
            }

            return $best;
        }

        return [
            'isbn13' => $isbn13,
            'title' => null,
            'publisher' => null,
            'coverUrl' => null,
            'detectedSeriesTitle' => null,
            'detectedVolumeNumber' => null,
            'detectedVariant' => 'CLASSIC',
            'source' => 'unknown',
        ];
    }

    /**
     * Executes Google Books, Open Library and BnF HTTP GET calls concurrently using curl_multi.
     *
     * @return array<string, string|null>
     */
    private static function fetchAllParallel(string $isbn13): array
    {
        $encodedIsbn = rawurlencode($isbn13);
        $bnfQuery = rawurlencode('bib.isbn any "' . $isbn13 . '"');

        $targets = [
            'google' => [
                'url' => 'https://www.googleapis.com/books/v1/volumes?q=isbn:' . $encodedIsbn,
                'timeoutMs' => 4500,
            ],
            'open_library' => [
                'url' => 'https://openlibrary.org/api/books?bibkeys=ISBN:' . $encodedIsbn . '&format=json&jscmd=data',
                'timeoutMs' => 4500,
            ],
            'bnf' => [
                'url' => 'https://catalogue.bnf.fr/api/SRU?version=1.2&operation=searchRetrieve&query=' . $bnfQuery . '&maximumRecords=1',
                'timeoutMs' => 5000,
            ],
        ];

        $mh = curl_multi_init();
        $handles = [];

        foreach ($targets as $key => $cfg) {
            $ch = curl_init($cfg['url']);
            if ($ch === false) {
                continue;
            }
            curl_setopt_array($ch, [
                CURLOPT_RETURNTRANSFER => true,
                CURLOPT_FOLLOWLOCATION => true,
                CURLOPT_MAXREDIRS => 3,
                CURLOPT_TIMEOUT_MS => $cfg['timeoutMs'],
                CURLOPT_CONNECTTIMEOUT_MS => 3000,
                CURLOPT_HTTPHEADER => ['User-Agent: Nakama-PWA/1.0'],
            ]);
            curl_multi_add_handle($mh, $ch);
            $handles[$key] = $ch;
        }

        $active = null;
        do {
            $status = curl_multi_exec($mh, $active);
            if ($active > 0 && $status === CURLM_OK) {
                if (curl_multi_select($mh, 0.2) === -1) {
                    usleep(10000);
                }
            }
        } while ($active > 0 && $status === CURLM_OK);

        $results = [];
        foreach ($handles as $key => $ch) {
            $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
            $body = curl_multi_getcontent($ch);
            $results[$key] = ($code >= 200 && $code < 300 && is_string($body) && $body !== '') ? $body : null;
            curl_multi_remove_handle($mh, $ch);
            curl_close($ch);
        }
        curl_multi_close($mh);

        return $results;
    }

    /**
     * @return array{
     *   isbn13: string,
     *   title: ?string,
     *   publisher: ?string,
     *   coverUrl: ?string,
     *   detectedSeriesTitle: ?string,
     *   detectedVolumeNumber: ?int,
     *   detectedVariant: string,
     *   source: string
     * }|null
     */
    private static function parseGoogleBooks(string $isbn13, ?string $raw): ?array
    {
        if ($raw === null) {
            return null;
        }
        $data = json_decode($raw, true);
        $info = $data['items'][0]['volumeInfo'] ?? null;
        if (!is_array($info) || empty($info['title']) || !is_string($info['title'])) {
            return null;
        }

        $title = $info['title'];
        $subtitle = !empty($info['subtitle']) && is_string($info['subtitle']) ? $info['subtitle'] : null;
        $fullTitle = $subtitle !== null ? ($title . ' ' . $subtitle) : $title;
        $parsed = self::parseTitleInfo($fullTitle);

        $rawCover = $info['imageLinks']['thumbnail'] ?? $info['imageLinks']['smallThumbnail'] ?? null;
        $coverUrl = is_string($rawCover) && $rawCover !== ''
            ? (preg_replace('/^http:\/\//i', 'https://', $rawCover) ?? $rawCover)
            : null;

        return [
            'isbn13' => $isbn13,
            'title' => $title,
            'publisher' => !empty($info['publisher']) && is_string($info['publisher']) ? $info['publisher'] : null,
            'coverUrl' => $coverUrl,
            'detectedSeriesTitle' => $parsed['seriesTitle'],
            'detectedVolumeNumber' => $parsed['volumeNumber'],
            'detectedVariant' => $parsed['variant'],
            'source' => 'google_books',
        ];
    }

    /**
     * @return array{
     *   isbn13: string,
     *   title: ?string,
     *   publisher: ?string,
     *   coverUrl: ?string,
     *   detectedSeriesTitle: ?string,
     *   detectedVolumeNumber: ?int,
     *   detectedVariant: string,
     *   source: string
     * }|null
     */
    private static function parseOpenLibrary(string $isbn13, ?string $raw): ?array
    {
        if ($raw === null) {
            return null;
        }
        $data = json_decode($raw, true);
        $book = $data['ISBN:' . $isbn13] ?? null;
        if (!is_array($book) || empty($book['title']) || !is_string($book['title'])) {
            return null;
        }

        $title = $book['title'];
        $parsed = self::parseTitleInfo($title);
        $pub = $book['publishers'][0]['name'] ?? null;
        $cover = $book['cover']['large'] ?? $book['cover']['medium'] ?? null;

        return [
            'isbn13' => $isbn13,
            'title' => $title,
            'publisher' => is_string($pub) && $pub !== '' ? $pub : null,
            'coverUrl' => is_string($cover) && $cover !== '' ? $cover : null,
            'detectedSeriesTitle' => $parsed['seriesTitle'],
            'detectedVolumeNumber' => $parsed['volumeNumber'],
            'detectedVariant' => $parsed['variant'],
            'source' => 'open_library',
        ];
    }

    /**
     * @return array{
     *   isbn13: string,
     *   title: ?string,
     *   publisher: ?string,
     *   coverUrl: ?string,
     *   detectedSeriesTitle: ?string,
     *   detectedVolumeNumber: ?int,
     *   detectedVariant: string,
     *   source: string
     * }|null
     */
    private static function parseBnf(string $isbn13, ?string $rawXml): ?array
    {
        if ($rawXml === null) {
            return null;
        }
        if (!preg_match('/<dc:title>([^<]+)<\/dc:title>/i', $rawXml, $titleMatch)) {
            return null;
        }

        $decodedTitle = html_entity_decode($titleMatch[1], ENT_QUOTES | ENT_XML1, 'UTF-8');
        $rawTitle = trim(preg_replace('/\s*\/.*$/u', '', $decodedTitle) ?? $decodedTitle);
        if ($rawTitle === '') {
            return null;
        }

        $publisher = null;
        if (preg_match('/<dc:publisher>([^<]+)<\/dc:publisher>/i', $rawXml, $pubMatch)) {
            $publisher = trim(html_entity_decode($pubMatch[1], ENT_QUOTES | ENT_XML1, 'UTF-8'));
        }

        $parsed = self::parseTitleInfo($rawTitle);

        return [
            'isbn13' => $isbn13,
            'title' => $rawTitle,
            'publisher' => ($publisher !== null && $publisher !== '') ? $publisher : null,
            'coverUrl' => null,
            'detectedSeriesTitle' => $parsed['seriesTitle'],
            'detectedVolumeNumber' => $parsed['volumeNumber'],
            'detectedVariant' => $parsed['variant'],
            'source' => 'bnf',
        ];
    }
}
