<?php
declare(strict_types=1);

return [
    'host' => '127.0.0.1',
    'port' => getenv('SAZACRM_TEST_PORT'),
    'database' => 'crm_check',
    'username' => getenv('SAZACRM_TEST_DB_USER'),
    'password' => getenv('SAZACRM_TEST_DB_PASSWORD'),
];
