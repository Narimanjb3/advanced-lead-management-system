<?php
declare(strict_types=1);

namespace SazaCrm;

use PDO;
use RuntimeException;

final class TransactionLock
{
    public static function acquire(PDO $connection, string $name): void
    {
        if (!$connection->inTransaction()) {
            throw new RuntimeException('A transaction is required to acquire a lock.');
        }
        if (!in_array($name, ['crm_data', 'crm_admin'], true)) {
            throw new RuntimeException('Unknown transaction lock.');
        }
        $query = $connection->prepare('SELECT name FROM transaction_locks WHERE name = ? FOR UPDATE');
        $query->execute([$name]);
        if ($query->fetchColumn() === false) {
            throw new RuntimeException('Transaction lock row is missing.');
        }
    }
}
