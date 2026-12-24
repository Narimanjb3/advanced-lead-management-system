<?php
declare(strict_types=1);

final class ApiFailure extends RuntimeException {}
$queryCount = 0;

function check(bool $ok, int $status = 400, string $message = 'Invalid request'): void {
    if (!$ok) throw new ApiFailure($message, $status);
}

function query(string $sql, array $args = []): never {
    $GLOBALS['queryCount']++;
    throw new RuntimeException('Database access should not occur for an oversized batch.');
}

require dirname(__DIR__) . '/php-backend/src/excel_integrated.php';
require dirname(__DIR__) . '/php-backend/src/import.php';

function expectOversizedBatch(callable $operation, string $name): void {
    try {
        $operation();
    } catch (ApiFailure $error) {
        if ($error->getCode() !== 413) throw new RuntimeException("{$name} returned HTTP {$error->getCode()}, expected 413.");
        return;
    }
    throw new RuntimeException("{$name} did not reject the oversized batch.");
}

$rows = array_fill(0, 2001, []);
$rights = ['import' => true, 'sync' => true, 'followups' => true];
$actor = ['id' => 'test-actor'];
$contract = ['exportColumns' => []];
$settings = [];
$body = ['mode' => 'import', 'rows' => $rows];

expectOversizedBatch(
    fn() => runIntegratedExcel(['mode' => 'create_only', 'rows' => $rows, 'requestId' => 'duplicate-request'], false),
    'Integrated Excel commit',
);
expectOversizedBatch(fn() => importRows(), 'Legacy lead import');

if ($queryCount !== 0) throw new RuntimeException("Oversized requests reached the database {$queryCount} time(s).");
fwrite(STDOUT, "Both PHP import endpoints rejected 2,001 rows with HTTP 413 before any database query.\n");
