<?php

declare(strict_types=1);

namespace Nakama\Auth;

final class Password
{
    // Precomputed bcrypt hash (cost 10) for constant-time user-enumeration protection
    private const DUMMY_BCRYPT = '$2y$10$CwTycUXWue0Thq9StjUM0uJ8p3bV2E5u1b/0.W2qK9yH7m9zG6Q2a';

    public static function hash(string $password): string
    {
        $algo = defined('PASSWORD_ARGON2ID') ? PASSWORD_ARGON2ID : PASSWORD_BCRYPT;
        return password_hash($password, $algo);
    }

    public static function verifyDummy(string $password): void
    {
        password_verify($password, self::DUMMY_BCRYPT);
    }

    /**
     * Verifies both modern PHP hashes ($argon2id$ / $2y$) and legacy Node.js
     * crypto.scrypt hashes (<32-hex-salt>:<128-hex-derivedKey>).
     *
     * @return array{valid: bool, needsRehash: bool}
     */
    public static function verify(string $password, string $storedHash): array
    {
        if (str_starts_with($storedHash, '$')) {
            $valid = password_verify($password, $storedHash);
            $algo = defined('PASSWORD_ARGON2ID') ? PASSWORD_ARGON2ID : PASSWORD_BCRYPT;
            return [
                'valid' => $valid,
                'needsRehash' => $valid && password_needs_rehash($storedHash, $algo),
            ];
        }

        // Legacy Node.js crypto.scrypt(password, saltHex, 64) format -> saltHex:derivedHex
        $parts = explode(':', $storedHash);
        if (count($parts) !== 2) {
            return ['valid' => false, 'needsRehash' => false];
        }

        [$salt, $expectedHex] = $parts;
        if ($salt === '' || !preg_match('/^[0-9a-f]{128}$/i', $expectedHex)) {
            return ['valid' => false, 'needsRehash' => false];
        }

        $derivedHex = self::scryptRfc7914($password, $salt, 16384, 8, 1, 64);
        $valid = hash_equals(strtolower($expectedHex), $derivedHex);

        return [
            'valid' => $valid,
            'needsRehash' => $valid, // Auto-upgrade to native PHP hash on successful login
        ];
    }

    /**
     * Pure-PHP 64-bit RFC 7914 scrypt implementation matching Node.js crypto.scrypt defaults
     * (N=16384, r=8, p=1, dkLen=64). Used only once per legacy user before transparent rehash.
     */
    public static function scryptRfc7914(
        string $password,
        string $salt,
        int $N = 16384,
        int $r = 8,
        int $p = 1,
        int $dkLen = 64
    ): string {
        $blockBytes = 128 * $r;
        $bRaw = hash_pbkdf2('sha256', $password, $salt, 1, $p * $blockBytes, true);

        $mixedRaw = '';
        for ($i = 0; $i < $p; $i++) {
            $chunk = substr($bRaw, $i * $blockBytes, $blockBytes);
            $mixedRaw .= self::roMix($chunk, $N, $r);
        }

        return hash_pbkdf2('sha256', $password, $mixedRaw, 1, $dkLen * 2, false);
    }

    private static function roMix(string $block, int $N, int $r): string
    {
        $wordCount = 32 * $r; // 256 uint32 words for r=8
        $unpacked = unpack('V' . $wordCount, $block);
        if (!is_array($unpacked)) {
            return str_repeat("\0", 128 * $r);
        }

        /** @var array<int, int> $X */
        $X = array_values($unpacked);
        /** @var array<int, array<int, int>> $V */
        $V = [];

        for ($i = 0; $i < $N; $i++) {
            $V[$i] = $X;
            $X = self::blockMix($X, $r);
        }

        $mask = $N - 1;
        $integerifyIdx = (2 * $r - 1) * 16; // Offset 240 for r=8

        for ($i = 0; $i < $N; $i++) {
            $j = $X[$integerifyIdx] & $mask;
            $vj = $V[$j];
            for ($k = 0; $k < $wordCount; $k++) {
                $X[$k] ^= $vj[$k];
            }
            $X = self::blockMix($X, $r);
        }

        return pack('V*', ...$X);
    }

    /**
     * @param array<int, int> $B
     * @return array<int, int>
     */
    private static function blockMix(array $B, int $r): array
    {
        $twoR = 2 * $r;
        $lo = ($twoR - 1) * 16;
        $x0 = $B[$lo];      $x1 = $B[$lo + 1];  $x2 = $B[$lo + 2];  $x3 = $B[$lo + 3];
        $x4 = $B[$lo + 4];  $x5 = $B[$lo + 5];  $x6 = $B[$lo + 6];  $x7 = $B[$lo + 7];
        $x8 = $B[$lo + 8];  $x9 = $B[$lo + 9];  $x10 = $B[$lo + 10]; $x11 = $B[$lo + 11];
        $x12 = $B[$lo + 12]; $x13 = $B[$lo + 13]; $x14 = $B[$lo + 14]; $x15 = $B[$lo + 15];

        $Y = array_fill(0, $twoR * 16, 0);
        $half = $r * 16;

        for ($i = 0; $i < $twoR; $i++) {
            $base = $i * 16;
            $b0 = $x0 ^ $B[$base];       $b1 = $x1 ^ $B[$base + 1];   $b2 = $x2 ^ $B[$base + 2];   $b3 = $x3 ^ $B[$base + 3];
            $b4 = $x4 ^ $B[$base + 4];   $b5 = $x5 ^ $B[$base + 5];   $b6 = $x6 ^ $B[$base + 6];   $b7 = $x7 ^ $B[$base + 7];
            $b8 = $x8 ^ $B[$base + 8];   $b9 = $x9 ^ $B[$base + 9];   $b10 = $x10 ^ $B[$base + 10]; $b11 = $x11 ^ $B[$base + 11];
            $b12 = $x12 ^ $B[$base + 12]; $b13 = $x13 ^ $B[$base + 13]; $b14 = $x14 ^ $B[$base + 14]; $b15 = $x15 ^ $B[$base + 15];

            $x0 = $b0; $x1 = $b1; $x2 = $b2; $x3 = $b3;
            $x4 = $b4; $x5 = $b5; $x6 = $b6; $x7 = $b7;
            $x8 = $b8; $x9 = $b9; $x10 = $b10; $x11 = $b11;
            $x12 = $b12; $x13 = $b13; $x14 = $b14; $x15 = $b15;

            for ($round = 0; $round < 4; $round++) {
                $t = ($x0 + $x12) & 0xffffffff;  $x4 ^= (($t << 7) | ($t >> 25)) & 0xffffffff;
                $t = ($x4 + $x0) & 0xffffffff;   $x8 ^= (($t << 9) | ($t >> 23)) & 0xffffffff;
                $t = ($x8 + $x4) & 0xffffffff;   $x12 ^= (($t << 13) | ($t >> 19)) & 0xffffffff;
                $t = ($x12 + $x8) & 0xffffffff;  $x0 ^= (($t << 18) | ($t >> 14)) & 0xffffffff;

                $t = ($x5 + $x1) & 0xffffffff;   $x9 ^= (($t << 7) | ($t >> 25)) & 0xffffffff;
                $t = ($x9 + $x5) & 0xffffffff;   $x13 ^= (($t << 9) | ($t >> 23)) & 0xffffffff;
                $t = ($x13 + $x9) & 0xffffffff;  $x1 ^= (($t << 13) | ($t >> 19)) & 0xffffffff;
                $t = ($x1 + $x13) & 0xffffffff;  $x5 ^= (($t << 18) | ($t >> 14)) & 0xffffffff;

                $t = ($x10 + $x6) & 0xffffffff;  $x14 ^= (($t << 7) | ($t >> 25)) & 0xffffffff;
                $t = ($x14 + $x10) & 0xffffffff; $x2 ^= (($t << 9) | ($t >> 23)) & 0xffffffff;
                $t = ($x2 + $x14) & 0xffffffff;  $x6 ^= (($t << 13) | ($t >> 19)) & 0xffffffff;
                $t = ($x6 + $x2) & 0xffffffff;   $x10 ^= (($t << 18) | ($t >> 14)) & 0xffffffff;

                $t = ($x15 + $x11) & 0xffffffff; $x3 ^= (($t << 7) | ($t >> 25)) & 0xffffffff;
                $t = ($x3 + $x15) & 0xffffffff;  $x7 ^= (($t << 9) | ($t >> 23)) & 0xffffffff;
                $t = ($x7 + $x3) & 0xffffffff;   $x11 ^= (($t << 13) | ($t >> 19)) & 0xffffffff;
                $t = ($x11 + $x7) & 0xffffffff;  $x15 ^= (($t << 18) | ($t >> 14)) & 0xffffffff;

                $t = ($x0 + $x3) & 0xffffffff;   $x1 ^= (($t << 7) | ($t >> 25)) & 0xffffffff;
                $t = ($x1 + $x0) & 0xffffffff;   $x2 ^= (($t << 9) | ($t >> 23)) & 0xffffffff;
                $t = ($x2 + $x1) & 0xffffffff;   $x3 ^= (($t << 13) | ($t >> 19)) & 0xffffffff;
                $t = ($x3 + $x2) & 0xffffffff;   $x0 ^= (($t << 18) | ($t >> 14)) & 0xffffffff;

                $t = ($x5 + $x4) & 0xffffffff;   $x6 ^= (($t << 7) | ($t >> 25)) & 0xffffffff;
                $t = ($x6 + $x5) & 0xffffffff;   $x7 ^= (($t << 9) | ($t >> 23)) & 0xffffffff;
                $t = ($x7 + $x6) & 0xffffffff;   $x4 ^= (($t << 13) | ($t >> 19)) & 0xffffffff;
                $t = ($x4 + $x7) & 0xffffffff;   $x5 ^= (($t << 18) | ($t >> 14)) & 0xffffffff;

                $t = ($x10 + $x9) & 0xffffffff;  $x11 ^= (($t << 7) | ($t >> 25)) & 0xffffffff;
                $t = ($x11 + $x10) & 0xffffffff; $x8 ^= (($t << 9) | ($t >> 23)) & 0xffffffff;
                $t = ($x8 + $x11) & 0xffffffff;  $x9 ^= (($t << 13) | ($t >> 19)) & 0xffffffff;
                $t = ($x9 + $x8) & 0xffffffff;   $x10 ^= (($t << 18) | ($t >> 14)) & 0xffffffff;

                $t = ($x15 + $x14) & 0xffffffff; $x12 ^= (($t << 7) | ($t >> 25)) & 0xffffffff;
                $t = ($x12 + $x15) & 0xffffffff; $x13 ^= (($t << 9) | ($t >> 23)) & 0xffffffff;
                $t = ($x13 + $x12) & 0xffffffff; $x14 ^= (($t << 13) | ($t >> 19)) & 0xffffffff;
                $t = ($x14 + $x13) & 0xffffffff; $x15 ^= (($t << 18) | ($t >> 14)) & 0xffffffff;
            }

            $x0 = ($b0 + $x0) & 0xffffffff;   $x1 = ($b1 + $x1) & 0xffffffff;
            $x2 = ($b2 + $x2) & 0xffffffff;   $x3 = ($b3 + $x3) & 0xffffffff;
            $x4 = ($b4 + $x4) & 0xffffffff;   $x5 = ($b5 + $x5) & 0xffffffff;
            $x6 = ($b6 + $x6) & 0xffffffff;   $x7 = ($b7 + $x7) & 0xffffffff;
            $x8 = ($b8 + $x8) & 0xffffffff;   $x9 = ($b9 + $x9) & 0xffffffff;
            $x10 = ($b10 + $x10) & 0xffffffff; $x11 = ($b11 + $x11) & 0xffffffff;
            $x12 = ($b12 + $x12) & 0xffffffff; $x13 = ($b13 + $x13) & 0xffffffff;
            $x14 = ($b14 + $x14) & 0xffffffff; $x15 = ($b15 + $x15) & 0xffffffff;

            $dest = (($i & 1) === 0) ? (($i >> 1) * 16) : ($half + (($i >> 1) * 16));
            $Y[$dest] = $x0;      $Y[$dest + 1] = $x1;  $Y[$dest + 2] = $x2;  $Y[$dest + 3] = $x3;
            $Y[$dest + 4] = $x4;  $Y[$dest + 5] = $x5;  $Y[$dest + 6] = $x6;  $Y[$dest + 7] = $x7;
            $Y[$dest + 8] = $x8;  $Y[$dest + 9] = $x9;  $Y[$dest + 10] = $x10; $Y[$dest + 11] = $x11;
            $Y[$dest + 12] = $x12; $Y[$dest + 13] = $x13; $Y[$dest + 14] = $x14; $Y[$dest + 15] = $x15;
        }

        return $Y;
    }
}
