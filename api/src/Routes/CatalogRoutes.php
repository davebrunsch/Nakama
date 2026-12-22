<?php

declare(strict_types=1);

namespace Nakama\Routes;

use Nakama\Auth\Session;
use Nakama\HttpException;
use Nakama\Request;
use Nakama\Response;
use Nakama\Router;
use Nakama\Services\AniListService;

final class CatalogRoutes
{
    public static function register(Router $router): void
    {
        $router->get('/api/catalog/search', [self::class, 'search']);
        $router->get('/api/catalog/anilist/:id', [self::class, 'anilistDetail']);
    }

    public static function search(Request $req): never
    {
        Session::requireAuth($req);

        $q = trim($req->query('q', '') ?? '');
        if (mb_strlen($q) < 2) {
            Response::json(['results' => []]);
        }

        try {
            $results = AniListService::searchManga($q);
            Response::json(['results' => $results]);
        } catch (\Throwable $e) {
            throw new HttpException('Impossible de contacter AniList (' . $e->getMessage() . ')', 502);
        }
    }

    public static function anilistDetail(Request $req): never
    {
        Session::requireAuth($req);

        $id = $req->paramInt('id');
        if ($id <= 0) {
            throw new HttpException('Identifiant AniList invalide', 400);
        }

        try {
            $media = AniListService::getMangaById($id);
        } catch (\Throwable $e) {
            throw new HttpException('Impossible de contacter AniList (' . $e->getMessage() . ')', 502);
        }

        if ($media === null) {
            throw new HttpException('Série introuvable sur AniList', 404);
        }

        Response::json(['media' => $media]);
    }
}
