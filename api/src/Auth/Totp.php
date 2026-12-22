<?php

declare(strict_types=1);

namespace Nakama\Auth;

final class Totp
{
    private const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    private const TOTP_STEP_SEC = 30;
    private const TOTP_DIGITS = 6;
    private const MFA_CHALLENGE_TTL_MS = 300000; // 5 minutes in ms

    private static function deriveAesKey(): string
    {
        return hash('sha256', 'nakama-totp-aes:' . Session::getSecret(), true);
    }

    public static function base32Encode(string $bytes): string
    {
        $bits = 0;
        $value = 0;
        $output = '';
        $len = strlen($bytes);

        for ($i = 0; $i < $len; $i++) {
            $value = ($value << 8) | ord($bytes[$i]);
            $bits += 8;
            while ($bits >= 5) {
                $output .= self::BASE32_ALPHABET[($value >> ($bits - 5)) & 31];
                $bits -= 5;
            }
        }

        if ($bits > 0) {
            $output .= self::BASE32_ALPHABET[($value << (5 - $bits)) & 31];
        }

        return $output;
    }

    public static function base32Decode(string $input): string
    {
        $cleaned = preg_replace('/[\s=-]/', '', strtoupper($input)) ?? '';
        $bits = 0;
        $value = 0;
        $out = '';
        $len = strlen($cleaned);

        for ($i = 0; $i < $len; $i++) {
            $idx = strpos(self::BASE32_ALPHABET, $cleaned[$i]);
            if ($idx === false) {
                continue;
            }
            $value = ($value << 5) | $idx;
            $bits += 5;
            if ($bits >= 8) {
                $out .= chr(($value >> ($bits - 8)) & 0xff);
                $bits -= 8;
            }
        }

        return $out;
    }

    public static function generateSecret(): string
    {
        return self::base32Encode(random_bytes(20));
    }

    public static function buildOtpAuthUri(string $username, string $secret): string
    {
        $issuer = 'Nakama';
        $label = rawurlencode($issuer . ':' . $username);
        $params = http_build_query([
            'secret' => $secret,
            'issuer' => $issuer,
            'algorithm' => 'SHA1',
            'digits' => (string) self::TOTP_DIGITS,
            'period' => (string) self::TOTP_STEP_SEC,
        ], '', '&', PHP_QUERY_RFC3986);

        return 'otpauth://totp/' . $label . '?' . $params;
    }

    private static function generateHotp(string $secretBytes, int $counter): string
    {
        $counterBytes = pack('J', $counter); // 64-bit unsigned big-endian
        $hmac = hash_hmac('sha1', $counterBytes, $secretBytes, true);
        $offset = ord($hmac[strlen($hmac) - 1]) & 0x0f;
        $binCode = ((ord($hmac[$offset]) & 0x7f) << 24)
            | ((ord($hmac[$offset + 1]) & 0xff) << 16)
            | ((ord($hmac[$offset + 2]) & 0xff) << 8)
            | (ord($hmac[$offset + 3]) & 0xff);

        $mod = $binCode % (10 ** self::TOTP_DIGITS);
        return str_pad((string) $mod, self::TOTP_DIGITS, '0', STR_PAD_LEFT);
    }

    public static function verifyCode(string $secret, string $rawCode, ?int $nowMs = null): bool
    {
        $cleaned = preg_replace('/\s+/', '', $rawCode) ?? '';
        if (!preg_match('/^\d{6}$/', $cleaned)) {
            return false;
        }

        $secretBytes = self::base32Decode($secret);
        if ($secretBytes === '') {
            return false;
        }

        $nowMs = $nowMs ?? (int) floor(microtime(true) * 1000);
        $currentCounter = intdiv(intdiv($nowMs, 1000), self::TOTP_STEP_SEC);

        foreach ([-1, 0, 1] as $delta) {
            $candidate = self::generateHotp($secretBytes, $currentCounter + $delta);
            if (hash_equals($candidate, $cleaned)) {
                return true;
            }
        }

        return false;
    }

    public static function encryptSecret(string $secret): string
    {
        $iv = random_bytes(12);
        $tag = '';
        $encrypted = openssl_encrypt(
            $secret,
            'aes-256-gcm',
            self::deriveAesKey(),
            OPENSSL_RAW_DATA,
            $iv,
            $tag,
            '',
            16
        );

        if ($encrypted === false) {
            throw new \RuntimeException('Échec du chiffrement AES-256-GCM TOTP');
        }

        return 'v1:' . bin2hex($iv) . ':' . bin2hex($tag) . ':' . bin2hex($encrypted);
    }

    public static function decryptSecret(string $stored): ?string
    {
        if (!str_starts_with($stored, 'v1:')) {
            return $stored;
        }

        $parts = explode(':', $stored);
        if (count($parts) !== 4) {
            return null;
        }

        [, $ivHex, $tagHex, $dataHex] = $parts;
        if ($ivHex === '' || $tagHex === '' || $dataHex === '') {
            return null;
        }

        $iv = @hex2bin($ivHex);
        $tag = @hex2bin($tagHex);
        $data = @hex2bin($dataHex);
        if ($iv === false || $tag === false || $data === false) {
            return null;
        }

        $decrypted = openssl_decrypt(
            $data,
            'aes-256-gcm',
            self::deriveAesKey(),
            OPENSSL_RAW_DATA,
            $iv,
            $tag
        );

        return $decrypted === false ? null : $decrypted;
    }

    private static function base64UrlEncode(string $raw): string
    {
        return rtrim(strtr(base64_encode($raw), '+/', '-_'), '=');
    }

    private static function base64UrlDecode(string $encoded): ?string
    {
        $remainder = strlen($encoded) % 4;
        if ($remainder > 0) {
            $encoded .= str_repeat('=', 4 - $remainder);
        }
        $decoded = base64_decode(strtr($encoded, '-_', '+/'), true);
        return $decoded === false ? null : $decoded;
    }

    public static function createMfaChallengeToken(int $userId, ?int $nowMs = null): string
    {
        $nowMs = $nowMs ?? (int) floor(microtime(true) * 1000);
        $json = json_encode([
            'userId' => $userId,
            'exp' => $nowMs + self::MFA_CHALLENGE_TTL_MS,
        ]);
        $payload = self::base64UrlEncode((string) $json);
        $sigRaw = hash_hmac('sha256', $payload, 'nakama-mfa-challenge:' . Session::getSecret(), true);
        return $payload . '.' . self::base64UrlEncode($sigRaw);
    }

    /**
     * @return array{userId: int}|null
     */
    public static function verifyMfaChallengeToken(string $token, ?int $nowMs = null): ?array
    {
        $parts = explode('.', $token);
        if (count($parts) !== 2 || $parts[0] === '' || $parts[1] === '') {
            return null;
        }

        [$payload, $sig] = $parts;
        $expectedRaw = hash_hmac('sha256', $payload, 'nakama-mfa-challenge:' . Session::getSecret(), true);
        $expectedSig = self::base64UrlEncode($expectedRaw);

        if (!hash_equals($expectedSig, $sig)) {
            return null;
        }

        $decoded = self::base64UrlDecode($payload);
        if ($decoded === null) {
            return null;
        }

        $parsed = json_decode($decoded, true);
        if (!is_array($parsed) || empty($parsed['userId']) || empty($parsed['exp'])) {
            return null;
        }

        $nowMs = $nowMs ?? (int) floor(microtime(true) * 1000);
        if ($nowMs > (int) $parsed['exp']) {
            return null;
        }

        return ['userId' => (int) $parsed['userId']];
    }
}
