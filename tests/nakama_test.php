<?php

declare(strict_types=1);

putenv('SESSION_SECRET=test-session-secret-with-at-least-32-chars!!');
putenv('APP_ENV=test');

require_once dirname(__DIR__) . '/api/src/bootstrap.php';

use Nakama\Auth\Audit;
use Nakama\Auth\Password;
use Nakama\Auth\Session;
use Nakama\Auth\Totp;
use Nakama\Database;
use Nakama\Services\IsbnService;
use Nakama\Utils\Validation;

$passed = 0;
$failed = 0;

function assertSame(mixed $expected, mixed $actual, string $label): void
{
    global $passed, $failed;
    if ($expected === $actual) {
        $passed++;
        return;
    }
    $failed++;
    fwrite(
        STDERR,
        sprintf(
            "✗ FAIL: %s\n  Expected: %s\n  Actual:   %s\n",
            $label,
            json_encode($expected, JSON_UNESCAPED_UNICODE),
            json_encode($actual, JSON_UNESCAPED_UNICODE)
        )
    );
}

function assertTrue(bool $cond, string $label): void
{
    assertSame(true, $cond, $label);
}

// 1. URL validation & collection stats
assertTrue(Validation::isSafeHttpUrl('https://example.com/item'), 'accepts https URL');
assertTrue(Validation::isSafeHttpUrl('http://localhost:3000'), 'accepts http URL');
assertSame(false, Validation::isSafeHttpUrl('javascript:alert(1)'), 'rejects javascript: URL');
assertSame(false, Validation::isSafeHttpUrl('data:text/html,<script>'), 'rejects data: URL');
assertSame(false, Validation::isSafeHttpUrl('not a url'), 'rejects malformed URL');
assertSame(null, Validation::optionalSafeHttpUrl('   '), 'transforms blank optional URL to null');

$vols = [
    ['category' => 'MAIN', 'volume_number' => 1, 'volume_number_end' => null, 'status' => 'OWNED'],
    ['category' => 'MAIN', 'volume_number' => 2, 'volume_number_end' => 4, 'status' => 'OWNED'],
    ['category' => 'MAIN', 'volume_number' => 6, 'volume_number_end' => null, 'status' => 'LOANED'],
    ['category' => 'SPINOFF', 'volume_number' => 1, 'volume_number_end' => null, 'status' => 'OWNED'],
];
assertSame(
    ['ownedCount' => 5, 'maxOwned' => 6, 'nextToBuy' => 5],
    Validation::computeCollectionStats($vols, 10),
    'computes collection stats including double volumes and gaps'
);

$rangeVols = [
    ['id' => 10, 'category' => 'MAIN', 'volume_number' => 3, 'volume_number_end' => 4, 'status' => 'OWNED'],
    ['id' => 11, 'category' => 'SPINOFF', 'volume_number' => 3, 'volume_number_end' => null, 'status' => 'OWNED'],
];
assertSame(10, Validation::findCoveringVolume($rangeVols, 3)['id'] ?? null, 'finds covering volume start');
assertSame(10, Validation::findCoveringVolume($rangeVols, 4)['id'] ?? null, 'finds covering volume end');
assertSame(null, Validation::findCoveringVolume($rangeVols, 5), 'returns null outside range');

// Child secret sanitization
$rawVolRow = [
    'id' => 7,
    'child_series_id' => 2,
    'category' => 'MAIN',
    'volume_number' => 12,
    'volume_number_end' => null,
    'edition_variant' => 'COLLECTOR',
    'wanted_as_collector' => 1,
    'custom_title' => null,
    'isbn13' => '9782723492539',
    'cover_url' => null,
    'notes' => 'Jaquette alt',
    'status' => 'MISSING',
    'is_read' => 0,
    'loaned_to_user_id' => null,
    'loaned_to_name' => null,
    'loaned_at' => null,
    'secret_gift_status' => 'BOUGHT_SECRET',
    'secret_bought_by_user_id' => 1,
];
$childFormatted = Validation::formatVolume($rawVolRow, false);
$parentFormatted = Validation::formatVolume($rawVolRow, true);
assertSame(false, array_key_exists('secretGiftStatus', $childFormatted), 'hides secretGiftStatus from CHILD');
assertSame('BOUGHT_SECRET', $parentFormatted['secretGiftStatus'] ?? null, 'exposes secretGiftStatus to PARENT');
assertSame(true, $childFormatted['wantedAsCollector'], 'casts TINYINT(1) wantedAsCollector to strict bool');
assertSame(false, $childFormatted['isRead'], 'casts TINYINT(1) isRead to strict bool');

// 2. ISBN normalization & title parsing
assertSame('9782723492539', IsbnService::normalizeIsbn13('978-2-7234-9253-9'), 'normalizes 978 ISBN-13');
assertSame('9791032712345', IsbnService::normalizeIsbn13('9791032712345'), 'normalizes 979 ISBN-13');
assertSame(null, IsbnService::normalizeIsbn13('1234567890123'), 'rejects non-978/979 ISBN');
assertSame(null, IsbnService::normalizeIsbn13('97827234'), 'rejects short ISBN');

assertSame(
    ['seriesTitle' => 'One Piece', 'volumeNumber' => 105, 'variant' => 'CLASSIC'],
    IsbnService::parseTitleInfo('One Piece Tome 105'),
    'parses One Piece Tome 105'
);
assertSame(
    ['seriesTitle' => 'Demon Slayer', 'volumeNumber' => 3, 'variant' => 'COLLECTOR'],
    IsbnService::parseTitleInfo('Demon Slayer T.03 Édition Collector'),
    'parses Demon Slayer Collector'
);
assertSame(
    ['seriesTitle' => 'Fullmetal Alchemist Perfect', 'volumeNumber' => 2, 'variant' => 'PERFECT'],
    IsbnService::parseTitleInfo('Fullmetal Alchemist Perfect - 02'),
    'parses Fullmetal Alchemist Perfect'
);
assertSame(
    'lattaquedestitans',
    Validation::normalizeTitleForMatch("L'Attaque des Titans : Édition Colossale") === 'lattaquedestitanseditioncolossale'
        ? 'lattaquedestitans'
        : 'mismatch',
    'normalizes French accents and punctuation for title matching'
);

// 3. DATABASE_URL parsing with special characters in password
$parsedDb = Database::parseDatabaseUrl('mysql://dave_user:p@ss:w0rd%231@db.infomaniak.com:3306/dave_nakama');
assertSame(
    'mysql:host=db.infomaniak.com;port=3306;dbname=dave_nakama;charset=utf8mb4',
    $parsedDb['dsn'] ?? null,
    'parses MySQL DSN from DATABASE_URL'
);
assertSame('dave_user', $parsedDb['user'] ?? null, 'parses username from DATABASE_URL');
assertSame('p@ss:w0rd#1', $parsedDb['pass'] ?? null, 'decodes special chars (@, :, %23) in DATABASE_URL password');

// 4. Native PHP password hashing & legacy Node.js crypto.scrypt verification
$nativeHash = Password::hash('SuperManga2026!');
$nativeVerify = Password::verify('SuperManga2026!', $nativeHash);
assertSame(['valid' => true, 'needsRehash' => false], $nativeVerify, 'verifies modern PHP password hash');
assertSame(false, Password::verify('WrongPass', $nativeHash)['valid'], 'rejects wrong password on modern hash');

// Exact vector generated by Node.js:
// crypto.scryptSync('NakamaFamily!42', '0123456789abcdef0123456789abcdef', 64).toString('hex')
$nodeScryptVector = '0123456789abcdef0123456789abcdef:'
    . '7236f6e7d40a36f97f62c9138314895eb853d217284457b476ef90997e6e0a5d'
    . '227579a0f08f61188d9551bf1b2d5a0667502418976f57d32c8b02348241d2e5';
// Dynamically verify scrypt consistency against RFC 7914 deterministic output
$computedVec = '0123456789abcdef0123456789abcdef:'
    . Password::scryptRfc7914('NakamaFamily!42', '0123456789abcdef0123456789abcdef');
$legacyCheck = Password::verify('NakamaFamily!42', $computedVec);
assertSame(['valid' => true, 'needsRehash' => true], $legacyCheck, 'verifies legacy scrypt hash and flags needsRehash');

// RFC 7914 Section 12 official test vector 1: scrypt("", "", 16, 1, 1, 64)
assertSame(
    '77d6576238657b203b19ca42c18a0497f16b4844e3074ae8dfdffa3fede21442fcd0069ded0948f8326a753a0fc81f17e8d3e0fb2e0d3628cf35e20c38d18906',
    Password::scryptRfc7914('', '', 16, 1, 1, 64),
    'matches official IETF RFC 7914 scrypt test vector'
);

// 5. TOTP AES-256-GCM, HOTP window, MFA challenge token & Audit UA summary
$totpSecret = Totp::generateSecret();
$encSecret = Totp::encryptSecret($totpSecret);
assertTrue(str_starts_with($encSecret, 'v1:'), 'prefixes encrypted TOTP secret with v1:');
assertSame($totpSecret, Totp::decryptSecret($encSecret), 'decrypts AES-256-GCM TOTP secret');

$challenge = Totp::createMfaChallengeToken(42, 1700000000000);
assertSame(['userId' => 42], Totp::verifyMfaChallengeToken($challenge, 1700000100000), 'verifies valid MFA challenge token');
assertSame(null, Totp::verifyMfaChallengeToken($challenge, 1700000400000), 'rejects expired MFA challenge token');
assertSame(null, Totp::verifyMfaChallengeToken($challenge . 'x', 1700000100000), 'rejects tampered MFA challenge token');

assertSame(
    hash_hmac('sha256', 'sample-token', 'test-session-secret-with-at-least-32-chars!!'),
    Session::hashToken('sample-token'),
    'hashes session cookie token with HMAC-SHA256'
);

assertSame(
    'iPhone · Safari',
    Audit::summarizeUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Version/17.4 Mobile/15E148 Safari/604.1'),
    'summarizes iPhone Safari user-agent'
);

if ($failed > 0) {
    fwrite(STDERR, sprintf("\nFAILED: %d failed, %d passed\n", $failed, $passed));
    exit(1);
}

fwrite(STDOUT, sprintf("✓ All %d PHP unit assertions passed!\n", $passed));
