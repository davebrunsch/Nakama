<?php

declare(strict_types=1);

namespace Nakama\Utils;

use Nakama\HttpException;

final class Validation
{
    public static function isSafeHttpUrl(string $val): bool
    {
        if (filter_var($val, FILTER_VALIDATE_URL) === false) {
            return false;
        }
        $parts = parse_url($val);
        if (!is_array($parts) || empty($parts['scheme']) || empty($parts['host'])) {
            return false;
        }
        $scheme = strtolower($parts['scheme']);
        return $scheme === 'http' || $scheme === 'https';
    }

    public static function optionalSafeHttpUrl(mixed $val, int $maxLen = 512): ?string
    {
        if ($val === null) {
            return null;
        }
        if (!is_string($val)) {
            throw new HttpException('URL invalide (http:// ou https:// requis)', 400);
        }
        $trimmed = trim($val);
        if ($trimmed === '') {
            return null;
        }
        if (mb_strlen($trimmed) > $maxLen || !self::isSafeHttpUrl($trimmed)) {
            throw new HttpException('URL invalide (http:// ou https:// requis)', 400);
        }
        return $trimmed;
    }

    public static function normalizeTitleForMatch(string $s): string
    {
        $lower = mb_strtolower($s, 'UTF-8');
        if (class_exists(\Normalizer::class)) {
            $norm = \Normalizer::normalize($lower, \Normalizer::FORM_D);
            if (is_string($norm)) {
                $lower = preg_replace('/\p{Mn}/u', '', $norm) ?? $lower;
            }
        } else {
            $trans = @iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $lower);
            if (is_string($trans)) {
                $lower = $trans;
            }
        }
        return preg_replace('/[^a-z0-9]/', '', $lower) ?? '';
    }

    /**
     * Supports both snake_case DB rows and camelCase volume arrays.
     *
     * @param array<int, array<string, mixed>> $seriesVolumes
     * @return array<string, mixed>|null
     */
    public static function findCoveringVolume(array $seriesVolumes, int $targetVolume): ?array
    {
        foreach ($seriesVolumes as $v) {
            $category = (string) ($v['category'] ?? '');
            if ($category !== 'MAIN') {
                continue;
            }
            $volNum = (int) ($v['volume_number'] ?? $v['volumeNumber'] ?? 0);
            $rawEnd = $v['volume_number_end'] ?? $v['volumeNumberEnd'] ?? null;
            $end = ($rawEnd !== null && (int) $rawEnd >= $volNum) ? (int) $rawEnd : $volNum;

            if ($targetVolume >= $volNum && $targetVolume <= $end) {
                return $v;
            }
        }
        return null;
    }

    /**
     * @param array<int, array<string, mixed>> $seriesVolumes
     * @return array{ownedCount: int, maxOwned: int, nextToBuy: ?int}
     */
    public static function computeCollectionStats(array $seriesVolumes, int $totalVolumesEditionFr): array
    {
        $covered = [];
        $maxOwned = 0;

        foreach ($seriesVolumes as $v) {
            $category = (string) ($v['category'] ?? '');
            if ($category !== 'MAIN') {
                continue;
            }
            $status = (string) ($v['status'] ?? '');
            if ($status === 'OWNED' || $status === 'LOANED') {
                $volNum = (int) ($v['volume_number'] ?? $v['volumeNumber'] ?? 0);
                $rawEnd = $v['volume_number_end'] ?? $v['volumeNumberEnd'] ?? null;
                $end = ($rawEnd !== null && (int) $rawEnd >= $volNum) ? (int) $rawEnd : $volNum;

                for ($n = $volNum; $n <= $end; $n++) {
                    $covered[$n] = true;
                    if ($n > $maxOwned) {
                        $maxOwned = $n;
                    }
                }
            }
        }

        $upperBound = $totalVolumesEditionFr > 0 ? $totalVolumesEditionFr : ($maxOwned + 1);
        $nextToBuy = null;
        for ($n = 1; $n <= $upperBound; $n++) {
            if (!isset($covered[$n])) {
                $nextToBuy = $n;
                break;
            }
        }

        return [
            'ownedCount' => count($covered),
            'maxOwned' => $maxOwned,
            'nextToBuy' => $nextToBuy,
        ];
    }

    /**
     * Formats a raw `volumes` SQL row to exact camelCase JSON contract, stripping parent secrets for CHILD users.
     *
     * @param array<string, mixed> $row
     * @return array<string, mixed>
     */
    public static function formatVolume(array $row, bool $isParent): array
    {
        $item = [
            'id' => (int) $row['id'],
            'childSeriesId' => (int) $row['child_series_id'],
            'category' => (string) $row['category'],
            'volumeNumber' => (int) $row['volume_number'],
            'volumeNumberEnd' => $row['volume_number_end'] !== null ? (int) $row['volume_number_end'] : null,
            'editionVariant' => (string) $row['edition_variant'],
            'wantedAsCollector' => (bool) $row['wanted_as_collector'],
            'customTitle' => $row['custom_title'] !== null ? (string) $row['custom_title'] : null,
            'isbn13' => $row['isbn13'] !== null ? (string) $row['isbn13'] : null,
            'coverUrl' => $row['cover_url'] !== null ? (string) $row['cover_url'] : null,
            'notes' => $row['notes'] !== null ? (string) $row['notes'] : null,
            'status' => (string) $row['status'],
            'isRead' => (bool) ($row['is_read'] ?? false),
            'loanedToUserId' => $row['loaned_to_user_id'] !== null ? (int) $row['loaned_to_user_id'] : null,
            'loanedToName' => $row['loaned_to_name'] !== null ? (string) $row['loaned_to_name'] : null,
            'loanedAt' => self::formatIsoDate($row['loaned_at'] ?? null),
        ];

        if ($isParent) {
            $item['secretGiftStatus'] = (string) ($row['secret_gift_status'] ?? 'NONE');
            $item['secretBoughtByUserId'] = $row['secret_bought_by_user_id'] !== null
                ? (int) $row['secret_bought_by_user_id']
                : null;
        }

        return $item;
    }

    public static function formatIsoDate(mixed $val): ?string
    {
        if ($val === null || $val === '') {
            return null;
        }
        $ts = strtotime((string) $val . ' UTC');
        if ($ts === false) {
            $ts = strtotime((string) $val);
        }
        return $ts !== false ? gmdate('Y-m-d\TH:i:s.000\Z', $ts) : (string) $val;
    }
}
