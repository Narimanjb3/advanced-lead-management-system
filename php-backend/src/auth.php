<?php
declare(strict_types=1);

// Password recovery and session introspection.
// Requires common.php (query, check, credentials, uuid) and an open global $db.
// Reset tokens: 32 random bytes, hex encoded, valid for RESET_TTL_MINUTES, single use.
// The plain token is never returned in an HTTP response and never logged.

const RESET_TTL_MINUTES = 30;

function appConfig(): array {
    $path = getenv('SAZACRM_CONFIG_PATH') ?: __DIR__.'/../config.local.php';
    $config = require $path;
    return is_array($config) ? $config : [];
}

function rateLimit(string $key, int $max, int $minutes = 10): void {
    $bucket = hash('sha256', 'recovery:'.$key, true);
    query(
        "INSERT INTO login_limits VALUES(?,1,NOW()+INTERVAL $minutes MINUTE) ON DUPLICATE KEY UPDATE attempts=IF(until_at<=NOW(),1,attempts+1),until_at=IF(until_at<=NOW(),NOW()+INTERVAL $minutes MINUTE,until_at)",
        [$bucket]
    );
    check((int) query('SELECT attempts FROM login_limits WHERE bucket=?', [$bucket])->fetchColumn() <= $max, 429, 'تلاش‌های زیاد؛ کمی بعد دوباره امتحان کنید.');
}

function issueResetToken(string $userId): string {
    query('DELETE FROM password_resets WHERE user_id=? AND used_at IS NULL', [$userId]);
    $token = bin2hex(random_bytes(32));
    query(
        'INSERT INTO password_resets(token_hash,user_id,expires_at) VALUES(?,?,DATE_ADD(UTC_TIMESTAMP(3), INTERVAL ? MINUTE))',
        [hash('sha256', $token, true), $userId, RESET_TTL_MINUTES]
    );
    return $token;
}

function deliverReset(string $email, string $token): bool {
    $config = appConfig();
    $base = $config['reset_base_url'] ?? '';
    $from = $config['reset_mail_from'] ?? '';
    if (!is_string($base) || $base === '' || !is_string($from) || $from === '' || preg_match('/[\r\n]/', $from)) {
        error_log('password reset: mail delivery is not configured');
        return false;
    }
    $subject = '=?UTF-8?B?'.base64_encode('بازیابی رمز عبور سازا CRM').'?=';
    $body = 'برای تعیین رمز عبور جدید روی لینک زیر کلیک کنید (معتبر تا '.RESET_TTL_MINUTES." دقیقه):\n\n"
        .$base.'#token='.$token."\n\nاگر این درخواست از شما نبود، این پیام را نادیده بگیرید.";
    $sent = mail($email, $subject, $body, "From: $from\r\nContent-Type: text/plain; charset=UTF-8");
    error_log('password reset: mail '.($sent ? 'accepted' : 'failed'));
    return $sent;
}

function passwordForgot(array $body): array {
    $email = is_string($body['email'] ?? null) ? strtolower(trim($body['email'])) : '';
    check($email !== '' && mb_strlen($email) <= 320, 400, 'ایمیل معتبر وارد کنید.');
    rateLimit('forgot-ip:'.($_SERVER['REMOTE_ADDR'] ?? ''), 10);
    rateLimit('forgot-email:'.$email, 5);
    query('DELETE FROM password_resets WHERE expires_at < UTC_TIMESTAMP(3) - INTERVAL 1 DAY');
    if (filter_var($email, FILTER_VALIDATE_EMAIL)) {
        $userId = query("SELECT id FROM users WHERE email=? AND status='active'", [$email])->fetchColumn();
        if ($userId) {
            $token = issueResetToken((string) $userId);
            deliverReset($email, $token);
        }
    }
    // Same answer whether or not the account exists (prevents account enumeration).
    return ['ok' => true, 'message' => 'اگر حساب فعالی با این ایمیل وجود داشته باشد، راهنمای بازیابی رمز ارسال می‌شود.'];
}

function passwordReset(array $body): array {
    rateLimit('reset-ip:'.($_SERVER['REMOTE_ADDR'] ?? ''), 30);
    $token = $body['token'] ?? null;
    check(is_string($token) && preg_match('/\A[0-9a-f]{64}\z/D', $token) === 1, 400, 'لینک بازیابی نامعتبر است.');
    check(is_string($body['password'] ?? null), 400, 'رمز عبور معتبر نیست.');
    $hash = hash('sha256', $token, true);
    $userId = query(
        "SELECT r.user_id FROM password_resets r JOIN users u ON u.id=r.user_id WHERE r.token_hash=? AND r.used_at IS NULL AND r.expires_at>UTC_TIMESTAMP(3) AND u.status='active' FOR UPDATE",
        [$hash]
    )->fetchColumn();
    check((bool) $userId, 400, 'لینک بازیابی نامعتبر یا منقضی شده است.');
    credentials((string) $userId, $body['password']); // validates length and revokes all sessions
    query('UPDATE password_resets SET used_at=UTC_TIMESTAMP(3) WHERE token_hash=?', [$hash]);
    query('DELETE FROM password_resets WHERE user_id=? AND used_at IS NULL', [(string) $userId]);
    return ['ok' => true, 'message' => 'رمز عبور تغییر کرد. با رمز جدید وارد شوید.'];
}

// Public (unauthenticated) recovery routes. Called from public/index.php after the
// origin/content-type checks and the transaction lock.
function publicRecovery(string $path, array $body): array {
    return match ($path) {
        '/api/auth/password/forgot' => passwordForgot($body),
        '/api/auth/password/reset' => passwordReset($body),
        default => throw new ApiFailure('مسیر یافت نشد.', 404),
    };
}
