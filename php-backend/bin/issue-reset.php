<?php
// Operator tool: issues a single-use password reset link for an active account.
// Run on the server only (CLI). Prints the link once; the token is not stored in plain text.
// Usage: php bin/issue-reset.php user@example.com
// Requires "reset_base_url" in the private config file (see config.example.php).
if (PHP_SAPI !== 'cli') exit;
require dirname(__DIR__).'/src/common.php';
require dirname(__DIR__).'/src/auth.php';
try {
    $email = strtolower(trim($argv[1] ?? ''));
    if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
        fwrite(STDERR, "Usage: php bin/issue-reset.php user@example.com\n");
        exit(2);
    }
    $base = appConfig()['reset_base_url'] ?? '';
    if (!is_string($base) || $base === '') {
        fwrite(STDERR, "reset_base_url is not configured.\n");
        exit(2);
    }
    global $db;
    $db = connection();
    $db->beginTransaction();
    SazaCrm\TransactionLock::acquire($db, 'crm_data');
    $userId = query("SELECT id FROM users WHERE email=? AND status='active'", [$email])->fetchColumn();
    if (!$userId) {
        $db->rollBack();
        fwrite(STDERR, "No active account for that email.\n");
        exit(1);
    }
    $token = issueResetToken((string) $userId);
    $db->commit();
    echo $base.'#token='.$token."\n";
    echo "Valid for ".RESET_TTL_MINUTES." minutes, single use.\n";
} catch (Throwable $error) {
    if (isset($db) && $db->inTransaction()) $db->rollBack();
    fwrite(STDERR, "Reset could not be issued.\n");
    exit(1);
}
