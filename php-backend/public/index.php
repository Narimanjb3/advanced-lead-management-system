<?php
declare(strict_types=1);
ini_set('display_errors','0');
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
require dirname(__DIR__).'/src/common.php';
require dirname(__DIR__).'/src/crm.php';

function dispatch(): array {
    global $db,$store,$actor,$settings,$rights,$contract,$method,$path,$body;
    $method=$_SERVER['REQUEST_METHOD'];
    $path=parse_url($_SERVER['REQUEST_URI'],PHP_URL_PATH);
    $local=PHP_SAPI==='cli-server' && $_SERVER['REMOTE_ADDR']==='127.0.0.1' && $_SERVER['HTTP_HOST']==='127.0.0.1:18397';
    check($local || (($_SERVER['HTTPS']??'')==='on' && in_array($_SERVER['HTTP_HOST'],['sazacrm.ir','www.sazacrm.ir'],true)),403);
    $write=$method!=='GET';
    if ($write) {
        check(($_SERVER['HTTP_ORIGIN']??'')===($local?'http://':'https://').$_SERVER['HTTP_HOST'],403);
        check(explode(';',$_SERVER['CONTENT_TYPE']??'')[0]==='application/json',415);
        $raw=file_get_contents('php://input',false,null,0,8388609);
        check(strlen($raw)<=8388608,413);
        $body=json_decode($raw,true,25);
        check(is_array($body));
    }
    $db=connection();
    if (!$write && $path==='/api/health') {
        check(query('SELECT COUNT(*) FROM transaction_locks')->fetchColumn()===2,503);
        return ['ok'=>true];
    }
    $store=new SazaCrm\SessionStore($db);
    $name=$local?'crm':'__Host-crm';
    $token=$_COOKIE[$name]??'';
    $cookie=['path'=>'/','secure'=>!$local,'samesite'=>'Strict'];
    if ($path==='/api/auth/login' && $method==='POST') {
        $pair=login($body);
        $store->revoke($token);
        setcookie($name,$pair['token'],$cookie+['httponly'=>true]);
        setcookie($name.'_csrf',$pair['csrf'],$cookie);
        return ['ok'=>true];
    }
    if ($write) {
        $db->beginTransaction();
        SazaCrm\TransactionLock::acquire($db,'crm_data');
    }
    $actor=$store->find($token);
    check($actor!==null,401,'ورود لازم است.');
    if ($write) check($store->verifyCsrf($actor,$_SERVER['HTTP_X_CSRF_TOKEN']??''),403);
    unset($actor['csrf_hash']);
    if ($path==='/api/auth/logout' && $method==='POST') {
        $store->revoke($token);
        foreach ([$name,$name.'_csrf'] as $key) setcookie($key,'',$cookie+['expires'=>1]);
        return ['ok'=>true];
    }
    $contract=json_decode(file_get_contents(__DIR__.'/../src/contract.json'),true,32,JSON_THROW_ON_ERROR);
    $settings=$contract['defaultSettings'];
    $saved=query("SELECT config FROM crm_settings WHERE id='main'")->fetchColumn();
    if ($saved) $settings=array_replace($settings,json_decode($saved,true,32,JSON_THROW_ON_ERROR));
    $admin=$actor['role']==='ceo';
    $manager=$actor['role']==='sales_manager';
    check($admin || $manager || $actor['role']==='sales_rep',403);
    $rights=['manage'=>$admin,'assign'=>$admin||$manager,'reports'=>$admin||$manager,'create'=>$admin||$manager];
    foreach (['archive','export','sync','import'] as $permission)
        $rights[$permission]=$admin || ($manager && $settings['managerCan'.ucfirst($permission)]);
    return crm();
}
try {
    $result=json_encode(dispatch(),JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE);
    if ($db->inTransaction()) $db->commit();
    echo $result;
} catch (Throwable $error) {
    if (isset($db) && $db->inTransaction()) $db->rollBack();
    $duplicate=$error instanceof PDOException && ($error->errorInfo[1]??0)===1062;
    http_response_code($error instanceof ApiFailure?$error->getCode():($duplicate?409:500));
    if (!$duplicate && !$error instanceof ApiFailure) error_log(get_class($error).' '.$error->getCode().' line '.$error->getLine());
    echo json_encode(['error'=>$error instanceof ApiFailure?$error->getMessage():($duplicate?'اطلاعات تکراری است.':'خطای داخلی سامانه')]);
}
