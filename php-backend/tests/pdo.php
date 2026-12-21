<?php
declare(strict_types=1);

use SazaCrm\Database;
use SazaCrm\TransactionLock;

require_once dirname(__DIR__) . '/src/Database.php';
require_once dirname(__DIR__) . '/src/TransactionLock.php';

$port = getenv('SAZACRM_TEST_PORT');
if ($port === false || $port === '') {
    throw new RuntimeException('SAZACRM_TEST_PORT is required for the disposable database.');
}

$config = [
    'host' => '127.0.0.1',
    'port' => $port,
    'database' => 'crm_check',
    'username' => getenv('SAZACRM_TEST_DB_USER'),
    'password' => getenv('SAZACRM_TEST_DB_PASSWORD'),
];
$connection = Database::connect($config);

if ($connection->query('SELECT COUNT(*) FROM transaction_locks')->fetchColumn() !== 2) {
    throw new RuntimeException('Expected lock rows were not found.');
}

$connection->beginTransaction();
try {
    $statement = $connection->prepare('INSERT INTO users (id, name, email) VALUES (?, ?, ?)');
    $statement->execute(['00000000-0000-4000-8000-000000000010', 'سازا', 'pdo-test@example.invalid']);
    $statement = $connection->prepare('SELECT name FROM users WHERE id = ?');
    $statement->execute(['00000000-0000-4000-8000-000000000010']);
    if ($statement->fetchColumn() !== 'سازا') {
        throw new RuntimeException('PDO Unicode round trip failed.');
    }
} finally {
    $connection->rollBack();
}

$statement = $connection->prepare('SELECT COUNT(*) FROM users WHERE id = ?');
$statement->execute(['00000000-0000-4000-8000-000000000010']);
if ((int) $statement->fetchColumn() !== 0) {
    throw new RuntimeException('PDO rollback failed.');
}

$competitor = Database::connect($config);
$competitor->exec('SET SESSION innodb_lock_wait_timeout = 1');
$connection->beginTransaction();
$competitor->beginTransaction();
try {
    TransactionLock::acquire($connection, 'crm_data');
    $timedOut = false;
    try {
        TransactionLock::acquire($competitor, 'crm_data');
    } catch (PDOException $error) {
        $timedOut = (int) ($error->errorInfo[1] ?? 0) === 1205;
    }
    if (!$timedOut) {
        throw new RuntimeException('Concurrent acquisition was not blocked.');
    }
    $connection->commit();
    TransactionLock::acquire($competitor, 'crm_data');
} finally {
    if ($connection->inTransaction()) $connection->rollBack();
    if ($competitor->inTransaction()) $competitor->rollBack();
}

echo "PDO MariaDB checks passed.\n";
