<?php
function importRows():array {
    global $body,$rights,$actor,$contract,$settings;
    $mode=$body['mode']??'';
    check(in_array($mode,['import','sync'],true) && $rights[$mode],403);
    $insert=$mode==='import' || ($body['addNew']??false)===true;
    check(!$insert || $rights['import'],403);
    $rows=$body['rows']??[];
    $rowCount=is_array($rows)?count($rows):0;
    check($rowCount>0 && $rowCount<=2000,413,'هر نوبت ورود باید بین ۱ تا ۲۰۰۰ ردیف داشته باشد؛ هیچ ردیفی ثبت نشد. فایل بزرگ‌تر را به بخش‌های حداکثر ۲۰۰۰ ردیفی تقسیم کنید.');
    $stats=['total'=>count($rows),'inserted'=>0,'updated'=>0,'unchanged'=>0,'skipped'=>0,'errors'=>0,'issues'=>[],'reasons'=>[]];
    $allowed=array_flip(array_column($contract['exportColumns'],0));
    $seen=[];
    foreach ($rows as $index=>$row) {
        if (!is_array($row)) $row=[];
        $reason=$row['error']??'';
        if (!is_string($reason)) $reason='';
        $category='invalid';
        try {
            check(!$reason && is_array($row['fields']??null));
            $fields=array_filter(array_intersect_key($row['fields'],$allowed),fn($value)=>is_string($value) && trim($value)!=='');
            check((bool)$fields);
            $id=$row['id']??null;
            check(!$id || validId($id));
            [$code,$mobile]=keyFields($fields);
            $matches=query('SELECT id FROM leads WHERE id=? OR tracking_key=? OR mobile_key=?',[$id,$code,$mobile])->fetchAll(PDO::FETCH_COLUMN);
            $category='conflict';
            check(count($matches)<=1 && (!$id || !$matches || $matches[0]===$id),409,'شناسه‌ها با هم سازگار نیستند.');
            if ($matches) {
                $target=$matches[0];
                $category='duplicate';
                check($mode==='sync' && !isset($seen[$target]),409,'پرونده تکراری است.');
                $old=lead($target);
                $category='archived';
                check($old['status']!=='archived',409,'پرونده بایگانی شده است.');
                $category='invalid';
                foreach ($fields as $key=>$value) if ($old[$key]===$value || (($body['policy']??'fill')!=='apply' && $old[$key]!==null)) unset($fields[$key]);
                if ($fields) saveLead($fields,$old);
                $stats[$fields?'updated':'unchanged']++;
            } else {
                $category='missing';
                check($insert,422,'پرونده پیدا نشد.');
                $category='invalid';
                check(!$id || $settings['config']['excel']['allowCustomUuidOnCreate'],422,'شناسه سفارشی مجاز نیست.');
                $target=saveLead($fields,null,$id);
                $stats['inserted']++;
            }
            $seen[$target]=true;
        } catch (ApiFailure $error) {
            $stats[in_array($category,['duplicate','missing','archived'])?'skipped':'errors']++;
            $stats['issues'][]=['row'=>$row['row']??($index+2),'category'=>$category,'reason'=>$reason?:$error->getMessage()];
            $stats['reasons'][$category]??=['category'=>$category,'label'=>$reason?:$error->getMessage(),'count'=>0,'hint'=>'ردیف را بازبینی کنید.'];
            $stats['reasons'][$category]['count']++;
        }
    }
    $stats['reasons']=array_values($stats['reasons']);
    query('INSERT INTO import_logs(id,filename,total_rows,inserted_count,updated_count,error_count,imported_by) VALUES(?,?,?,?,?,?,?)',[uuid(),mb_substr($body['filename']??'',0,250),count($rows),$stats['inserted'],$stats['updated'],$stats['errors'],$actor['id']]);
    eventLog('excel.'.$mode,null,(string)count($rows));
    return compact('stats');
}
