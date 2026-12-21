<?php
declare(strict_types=1);

use SazaCrm\Database;

require_once dirname(__DIR__) . '/src/Database.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

$path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);
if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'GET' || $path !== '/api/health') {
    http_response_code(503);
    echo json_encode(['error' => 'PHP API is not implemented yet.'], JSON_THROW_ON_ERROR);
    exit;
}

try {
    $configPath = getenv('SAZACRM_CONFIG_PATH');
    if (!is_string($configPath) || $configPath === '' || !is_file($configPath)) {
        throw new RuntimeException('Database configuration is unavailable.');
    }
    $config = require $configPath;
    if (!is_array($config)) {
        throw new RuntimeException('Database configuration is invalid.');
    }
    Database::connect($config)->query('SELECT 1')->fetchColumn();
    echo json_encode(['ok' => true], JSON_THROW_ON_ERROR);
} catch (Throwable $error) {
    error_log('SazaCRM database health check failed: ' . get_class($error));
    http_response_code(503);
    echo json_encode(['ok' => false], JSON_THROW_ON_ERROR);
}
