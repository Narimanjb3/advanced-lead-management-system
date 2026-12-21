<?php
declare(strict_types=1);

return [
    'allowed_hosts' => ['crm.example.invalid'],
    'base_path' => '', // or '/crm' with matching static build
    'storage_path' => '', // defaults to private storage/
    'host' => 'replace_me',
    'port' => 3306,
    'database' => 'replace_me',
    'username' => 'replace_me',
    'password' => 'replace_me',
    // Password recovery (optional). Leave reset_mail_from empty to disable mail delivery;
    // use bin/issue-reset.php for operator-issued links instead.
    'reset_base_url' => 'https://replace_me.example/reset-password',
    'reset_mail_from' => '',
];
