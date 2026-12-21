<?php
declare(strict_types=1);
require_once __DIR__.'/Database.php';
require_once __DIR__.'/TransactionLock.php';
require_once __DIR__.'/SessionStore.php';

final class ApiFailure extends RuntimeException {}
function check(bool $ok, int $status=400, string $message='درخواست معتبر نیست.'): void {
    if (!$ok) throw new ApiFailure($message,$status);
}
function query(string $sql, array $args=[]): PDOStatement {
    global $db;
    $stmt=$db->prepare($sql);
    $stmt->execute($args);
    return $stmt;
}
function uuid(): string {
    $hex=bin2hex(random_bytes(16));
    $hex[12]='4';
    $hex[16]=dechex(8 | (hexdec($hex[16]) & 3));
    return vsprintf('%s%s-%s-%s-%s-%s%s%s',str_split($hex,4));
}
function appConfig(): array {
    static $loaded = null;
    if ($loaded !== null) return $loaded;
    $override = getenv('SAZACRM_CONFIG_PATH');
    $current = dirname(__DIR__).'/config.local.php';
    $legacy = dirname(__DIR__, 2).'/config.local.php';
    $path = $override !== false && $override !== '' ? $override : (file_exists($current) ? $current : $legacy);
    if (!is_file($path) || !is_readable($path)) {
        error_log('CRM private configuration is missing or unreadable.');
        throw new ApiFailure('تنظیمات خصوصی سامانه در دسترس نیست.',503);
    }
    $config = require $path;
    if (!is_array($config)) {
        error_log('CRM private configuration must return an array.');
        throw new ApiFailure('تنظیمات خصوصی سامانه معتبر نیست.',503);
    }
    return $loaded = $config;
}
function connection(): PDO {
    return SazaCrm\Database::connect(appConfig());
}
function credentials(string $id, string $password): void {
    check(strlen($password)>=14 && strlen($password)<=72 && !str_contains($password,chr(0)));
    query('INSERT INTO user_credentials(user_id,password_hash) VALUES(?,?) ON DUPLICATE KEY UPDATE password_hash=VALUES(password_hash),changed_at=UTC_TIMESTAMP(3)',[$id,password_hash($password,PASSWORD_DEFAULT)]);
    query('DELETE FROM auth_sessions WHERE user_id=?',[$id]);
}
function login(array $body): array {
    global $store;
    $email=$body['email']??'';
    $password=$body['password']??'';
    check(is_string($email) && is_string($password));
    $email=strtolower(trim($email));
    check(strlen($password)<=72 && !str_contains($password,chr(0)) && strlen($email)<=320);
    query('DELETE FROM login_limits WHERE until_at<NOW() LIMIT 50');
    query('DELETE FROM auth_sessions WHERE expires_at<NOW() LIMIT 50');
    foreach (['ip:'.$_SERVER['REMOTE_ADDR']=>60,'user:'.$email=>10] as $key=>$max) {
        $bucket=hash('sha256',$key,true);
        query('INSERT INTO login_limits VALUES(?,1,NOW()+INTERVAL 10 MINUTE) ON DUPLICATE KEY UPDATE attempts=IF(until_at<=NOW(),1,attempts+1),until_at=IF(until_at<=NOW(),NOW()+INTERVAL 10 MINUTE,until_at)',[$bucket]);
        check(query('SELECT attempts FROM login_limits WHERE bucket=?',[$bucket])->fetchColumn()<=$max,429,'کمی بعد دوباره تلاش کنید.');
    }
    $entry=query("SELECT id,password_hash FROM users JOIN user_credentials ON id=user_id WHERE email=? AND status='active'",[$email])->fetch();
    $valid=password_verify($password,$entry['password_hash']??'$2y$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2uheWG/igi.');
    check($valid && $entry,401,'ایمیل یا رمز اشتباه است.');
    query('DELETE FROM login_limits WHERE bucket=?',[$bucket]);
    return $store->create($entry['id']);
}
