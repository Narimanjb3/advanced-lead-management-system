<?php
declare(strict_types=1);
function startDay(int $year): int {
    $dates=[21,22,22,21,21,22,22,21,21,21,22,21,21,21,22,21,21,21,22,21,21,21,22,21,21,21,22,21,21,21,22,21,21,21,22,21,21,21,22,21,21,21,21,21,21,21,21,21,21,21,21,21,21,21,21,21,21,21,21,21,21,21,21,21,21,21,21,21,21,21,21,21,21,21,21,20,21,21,21,20,21,21,21,20,21,21,21,20,21,21,21,20,21,21,21,20,21,21,21,20,21,21,21,20,21,21,21,20,20,21,21,20,20,21,21,20,20,21,21,20,20,21,21,20,20,21,21,20,20,21,21,20,20,21,21,20,20,21,21,20,20,20,21,20,20,20,21,20,20,20,21,20,20,20,21,20,20,20,21,20,20,20,21,20,20,20,21,20,20,20,21,20,20,20,20,20,20,20,20,21,21,21,21,21,21,21,21,21,21,21,21,21,21,21,21,21,21,21,21,21,21,21,21,20,21,21,21,20,21,21,21,20,21,21,21,20,21,21,21,20,21,21,21,20,21,21,21,20,21,21,21,20,21,21,21,20,21,21,21,20,20,21,21,20,20,21,21,20,20,21,21,20,20,21,21,20,20,21,21,20,20,21,21,20,20,21,21,20,20,21,21,20,20,20,21,20,20,20,21,21,21,21,22,21,21,21,22,21,21,21,22,21,21,21,22,21,21,21,22,21,21,21];
    check(isset($dates[$year-1300]));
    return gmmktime(0,0,0,3,$dates[$year-1300],$year+621);
}
function today(): string {
    $time=strtotime(gmdate('Y-m-d',time()+12600).' UTC');
    $year=(int)gmdate('Y',$time)-621;
    if ($time<startDay($year)) $year--;
    $days=(int)(($time-startDay($year))/86400);
    return sprintf('%04d/%02d/%02d',$year,$days<186?1+intdiv($days,31):7+intdiv($days-186,30),1+($days<186?$days%31:($days-186)%30));
}
function latin(string $value):string {
    return strtr($value,array_combine(mb_str_split('۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩'),str_split('01234567890123456789')));
}
function keyFields(array $row):array {
    $phone=preg_replace('/^(0098|98|0)?(9\d{9})$/','0$2',preg_replace('/\D/','',latin($row['mobilePhone']??'')));
    return [trim($row['trackingCode']??'')===''?null:mb_strtoupper(latin(trim($row['trackingCode']))),preg_match('/^09\d{9}$/D',$phone)?$phone:null];
}
function eventLog(string $kind,?string $id=null,?string $detail=null):array {
    global $actor;
    query('INSERT INTO crm_activity(id,kind,label,actor_id,lead_id,detail) VALUES(?,?,?,?,?,?)',[uuid(),$kind,$kind,$actor['id'],$id,$detail]);
    return ['message'=>'تغییرات ثبت شد.'];
}
function scopeSql():string {
    if (function_exists('scopeSqlFor')) return scopeSqlFor('l','assigned_to');
    global $actor,$rights,$db;
    return $rights['reports']?'1':'l.assigned_to='.$db->quote($actor['id']);
}
function fieldsSql():string {
    global $contract;
    $cols=['l.id','l.status','l.assigned_to AS assignedTo','u.name AS assigneeName',"CONCAT(REPLACE(l.created_at,' ','T'),'Z') AS createdAt","CONCAT(REPLACE(l.updated_at,' ','T'),'Z') AS updatedAt"];
    foreach ($contract['exportColumns'] as [$key]) $cols[]='l.'.snake($key).' AS '.$key;
    return 'SELECT '.implode(',',$cols).' FROM leads l LEFT JOIN users u ON u.id=l.assigned_to WHERE ';
}
function snake(string $key):string {return strtolower(preg_replace('/[A-Z]/','_$0',$key));}
function lead(string $id):array {
    $row=query(fieldsSql().scopeSql().' AND l.id=?',[$id])->fetch();
    check((bool)$row,404);
    return function_exists('decorateCase') ? decorateCase($row) : $row;
}
function leadAfterAuthorizedMutation(string $id):array {
    $row=query(fieldsSql().'l.id=?',[$id])->fetch();
    check((bool)$row,404);
    return function_exists('decorateCase') ? decorateCase($row) : $row;
}
function tracking():string {
    global $settings;
    return $settings['config']['excel']['trackingPrefix'].strtoupper(bin2hex(random_bytes(7)));
}
function saveLead(array $input,?array $old=null,?string $custom=null,?string $status=null):string {
    global $contract,$settings,$rights,$actor;
    $id=$old['id']??$custom??uuid();
    $row=$old??[];
    foreach ($contract['exportColumns'] as [$key]) {
        $value=array_key_exists($key,$input)?$input[$key]:($row[$key]??null);
        check($value===null || is_string($value));
        $value=trim($value??'');
        check(mb_strlen($value)<=($key==='trackingCode'?120:8000));
        $row[$key]=$value===''?null:$value;
    }
    if (!$old && !$row['trackingCode'] && $settings['config']['excel']['autoGenerateTracking']) $row['trackingCode']=tracking();
    $row['accountType']??=$row['companyName']?'حقوقی':'حقیقی';
    check(in_array($row['accountType'],['حقوقی','حقیقی'],true));
    check($row['fullName']!==null,422,'نام الزامی است.');
    foreach ($settings['config']['columns']['required'] as $key) check(!empty($row[$key]),422,'ستون اجباری خالی است: '.$key);
    if ($row['nextActionDate']) {
        $date=latin($row['nextActionDate']);
        check((bool)preg_match('~^(\d{4})/(\d{2})/(\d{2})$~D',$date,$parts));
        [, $year,$month,$day]=array_map('intval',$parts);
        check($month>=1 && $month<=12 && $day>=1 && $day<=($month<=6?31:($month<12?30:(startDay($year+1)-startDay($year))/86400-336)) && $year>=1300 && $year<=1600);
        $row['nextActionDate']=$date;
    }
    $assigned=$old['assignedTo']??(!$old && in_array($actor['role'] ?? '', ['sales_manager','sales_rep'], true) ? $actor['id'] : null);
    if (array_key_exists('assignedTo',$input) && ($input['assignedTo']?:null)!==$assigned) {
        check($rights['assign'],403);
        $assigned=$input['assignedTo']?:null;
        if ($assigned) {
            check((bool)query("SELECT 1 FROM users WHERE id=? AND status='active'",[$assigned])->fetchColumn());
            if (function_exists('canAssignTo')) check(canAssignTo($assigned),403,'مسئول انتخاب‌شده خارج از محدوده دسترسی شما است.');
        }
    }
    $stage=$row['contactStage'];
    $state=$status??match($stage){$contract['stages'][5]=>'won',$contract['stages'][6]=>'lost',default=>'active'};
    [$code,$mobile]=keyFields($row);
    $values=['tracking_key'=>$code,'mobile_key'=>$mobile,'assigned_to'=>$assigned,'status'=>$state];
    foreach ($contract['exportColumns'] as [$key]) $values[snake($key)]=$row[$key];
    $set=implode('=?,',array_keys($values)).'=?';
    query($old?"UPDATE leads SET $set,updated_at=GREATEST(NOW(3),updated_at+INTERVAL 1000 MICROSECOND) WHERE id=?":"INSERT INTO leads SET $set,id=?",[...array_values($values),$id]);
    return $id;
}
