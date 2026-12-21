<?php
if (PHP_SAPI!=='cli') exit;
require dirname(__DIR__).'/src/common.php';
$email=strtolower(trim($argv[1]??''));
check((bool)filter_var($email,FILTER_VALIDATE_EMAIL));
check(!stream_isatty(STDIN),400,'Supply a password through a private pipe.');
$password=rtrim(stream_get_contents(STDIN),"\r\n");
$db=connection();
$db->beginTransaction();
SazaCrm\TransactionLock::acquire($db,'crm_admin');
$id=query('SELECT id FROM users WHERE email=?',[$email])->fetchColumn();
if (!$id) {
    check(!query('SELECT COUNT(*) FROM users')->fetchColumn(),409,'Unknown account.');
    $id=uuid();
    query("INSERT INTO users(id,name,email,role) VALUES(?,?,?,'ceo')",[$id,'مدیر سیستم',$email]);
}
credentials($id,$password);
$db->commit();
echo "Account configured.\n";
