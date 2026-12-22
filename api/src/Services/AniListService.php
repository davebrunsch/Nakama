<?php

declare(strict_types=1);

namespace Nakama\Services;

final class AniListService
{
    private const ENDPOINT = 'https://graphql.anilist.co';

    private const SEARCH_MANGA_QUERY = <<<'GRAPHQL'
query ($search: String, $page: Int, $perPage: Int) {
  Page(page: $page, perPage: $perPage) {
    media(search: $search, type: MANGA, sort: POPULARITY_DESC) {
      id
      title {
        romaji
        english
        native
      }
      description(asHtml: false)
      coverImage {
        extraLarge
        large
      }
      status
      volumes
    }
  }
}
GRAPHQL;

    private const MANGA_DETAIL_QUERY = <<<'GRAPHQL'
query ($id: Int) {
  Media(id: $id, type: MANGA) {
    id
    title {
      romaji
      english
      native
    }
    description(asHtml: false)
    coverImage {
      extraLarge
      large
    }
    status
    volumes
    characters(sort: FAVOURITES_DESC, perPage: 15) {
      nodes {
        id
        name {
          full
        }
        image {
          large
        }
      }
    }
  }
}
GRAPHQL;

    /**
     * @return array<int, array<string, mixed>>
     */
    public static function searchManga(string $search): array
    {
        $data = self::query(self::SEARCH_MANGA_QUERY, [
            'search' => $search,
            'page' => 1,
            'perPage' => 12,
        ]);

        $mediaList = $data['Page']['media'] ?? [];
        if (!is_array($mediaList)) {
            return [];
        }

        $results = [];
        foreach ($mediaList as $media) {
            if (is_array($media)) {
                $results[] = self::mapMedia($media);
            }
        }
        return $results;
    }

    /**
     * @return array<string, mixed>|null
     */
    public static function getMangaById(int $id): ?array
    {
        $data = self::query(self::MANGA_DETAIL_QUERY, ['id' => $id]);
        $media = $data['Media'] ?? null;
        if (!is_array($media)) {
            return null;
        }
        return self::mapMedia($media);
    }

    /**
     * @param array<string, mixed> $variables
     * @return array<string, mixed>
     */
    private static function query(string $query, array $variables): array
    {
        $payload = json_encode([
            'query' => $query,
            'variables' => (object) $variables,
        ]);

        $ch = curl_init(self::ENDPOINT);
        if ($ch === false) {
            throw new \RuntimeException('Impossible d’initialiser cURL');
        }

        curl_setopt_array($ch, [
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => $payload,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 8,
            CURLOPT_CONNECTTIMEOUT => 4,
            CURLOPT_HTTPHEADER => [
                'Content-Type: application/json',
                'Accept: application/json',
                'User-Agent: Nakama-PWA/1.0',
            ],
        ]);

        $raw = curl_exec($ch);
        $httpCode = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $curlErr = curl_error($ch);
        curl_close($ch);

        if (!is_string($raw) || $raw === '') {
            throw new \RuntimeException($curlErr !== '' ? $curlErr : 'Erreur réseau AniList');
        }
        if ($httpCode < 200 || $httpCode >= 300) {
            throw new \RuntimeException('AniList HTTP ' . $httpCode);
        }

        $decoded = json_decode($raw, true);
        if (!is_array($decoded)) {
            throw new \RuntimeException('Réponse JSON AniList invalide');
        }
        if (!empty($decoded['errors']) && is_array($decoded['errors'])) {
            $firstMsg = $decoded['errors'][0]['message'] ?? 'Erreur GraphQL AniList';
            throw new \RuntimeException((string) $firstMsg);
        }
        if (!isset($decoded['data']) || !is_array($decoded['data'])) {
            throw new \RuntimeException('Réponse AniList vide');
        }

        return $decoded['data'];
    }

    private static function cleanSynopsis(mixed $raw): ?string
    {
        if (!is_string($raw) || trim($raw) === '') {
            return null;
        }
        $cleaned = preg_replace('/<[^>]+>/', '', $raw) ?? $raw;
        $cleaned = preg_replace("/\n{3,}/", "\n\n", $cleaned) ?? $cleaned;
        $cleaned = trim($cleaned);
        return $cleaned !== '' ? $cleaned : null;
    }

    /**
     * @param array<string, mixed> $media
     * @return array<string, mixed>
     */
    private static function mapMedia(array $media): array
    {
        $id = (int) ($media['id'] ?? 0);
        $title = is_array($media['title'] ?? null) ? $media['title'] : [];
        $english = !empty($title['english']) ? (string) $title['english'] : null;
        $romaji = !empty($title['romaji']) ? (string) $title['romaji'] : null;
        $native = !empty($title['native']) ? (string) $title['native'] : null;

        $titleFr = $english ?? $romaji ?? $native ?? ('Manga #' . $id);
        $titleOriginal = $native ?? $romaji ?? null;
        $statusFr = (($media['status'] ?? '') === 'FINISHED') ? 'FINISHED' : 'ONGOING';

        $cover = is_array($media['coverImage'] ?? null) ? $media['coverImage'] : [];
        $coverUrl = !empty($cover['extraLarge'])
            ? (string) $cover['extraLarge']
            : (!empty($cover['large']) ? (string) $cover['large'] : null);

        $characters = [];
        $nodes = $media['characters']['nodes'] ?? [];
        if (is_array($nodes)) {
            foreach ($nodes as $node) {
                if (!is_array($node)) {
                    continue;
                }
                $fullName = $node['name']['full'] ?? null;
                if (!is_string($fullName) || trim($fullName) === '') {
                    continue;
                }
                $characters[] = [
                    'anilistCharId' => (int) ($node['id'] ?? 0),
                    'name' => $fullName,
                    'imageUrl' => !empty($node['image']['large']) ? (string) $node['image']['large'] : null,
                ];
            }
        }

        return [
            'anilistId' => $id,
            'titleFr' => $titleFr,
            'titleOriginal' => $titleOriginal,
            'synopsis' => self::cleanSynopsis($media['description'] ?? null),
            'coverUrl' => $coverUrl,
            'statusFr' => $statusFr,
            'volumes' => isset($media['volumes']) && $media['volumes'] !== null ? (int) $media['volumes'] : null,
            'characters' => $characters,
        ];
    }
}
