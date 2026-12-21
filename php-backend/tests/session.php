<?php
declare(strict_types=1);

use SazaCrm\Database;
use SazaCrm\SessionStore;

require_once dirname(__DIR__) . '/src/Database.php';
require_once dirname(__DIR__) . '/src/SessionStore.php';

$port = getenv('SAZACRM_TEST_PORT');
if ($port === false || $port === '') {
    throw new RuntimeException('SAZACRM_TEST_PORT is required for the disposable database.');
}
$connection = Database::connect([
    'host' => '127.0.0.1',
    'port' => $port,
    'database' => 'crm_check',
    'username' => getenv('SAZACRM_TEST_DB_USER'),
    'password' => getenv('SAZACRM_TEST_DB_PASSWORD'),
]);
$connection->beginTransaction();
try {
    $userId = '00000000-0000-4000-8000-000000000011';
    $statement = $connection->prepare('INSERT INTO users (id, name, email, role) VALUES (?, ?, ?, ?)');
    $statement->execute([$userId, 'کاربر آزمایشی', 'session@example.invalid', 'ceo']);
    $store = new SessionStore($connection);
    $tokens = $store->create($userId);
    $session = $store->find($tokens['token']);
    if ($session === null || $session['id'] !== $userId || !$store->verifyCsrf($session, $tokens['csrf'])) {
        throw new RuntimeException('Valid session or CSRF verification failed.');
    }
    if ($store->find('invalid') !== null || $store->verifyCsrf($session, str_repeat('a', 64))) {
        throw new RuntimeException('Invalid token was accepted.');
    }
    $statement = $connection->prepare("UPDATE users SET status = 'inactive' WHERE id = ?");
    $statement->execute([$userId]);
    if ($store->find($tokens['token']) !== null) {
        throw new RuntimeException('Inactive user session was accepted.');
    }
    $statement = $connection->prepare("UPDATE users SET status = 'active' WHERE id = ?");
    $statement->execute([$userId]);
    $connection->exec('UPDATE auth_sessions SET expires_at = UTC_TIMESTAMP(3) - INTERVAL 1 SECOND');
    if ($store->find($tokens['token']) !== null) {
        throw new RuntimeException('Expired session was accepted.');
    }
    $fresh = $store->create($userId);
    $store->revoke($fresh['token']);
    if ($store->find($fresh['token']) !== null) {
        throw new RuntimeException('Revoked session was accepted.');
    }
} finally {
    $connection->rollBack();
}
echo "Session checks passed.\n";
