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
    $requestKey=isset($body['requestId']) && is_string($body['requestId']) && trim($body['requestId'])!=='' ? trim($body['requestId']) : null;
    if ($requestKey!==null) {
        check(validId($requestKey),400,'شناسه یکتای دسته اکسل معتبر نیست.');
        check(caseTableReady('excel_import_batches'),503,'برای ثبت امن دسته‌های اکسل، مهاجرت ۰۰۶ باید نصب شده باشد.');
        $previous=query('SELECT actor_id,report_impact_json FROM excel_import_batches WHERE request_key=?',[$requestKey])->fetch();
        if ($previous) {
            check((string)($previous['actor_id']??'')===(string)$actor['id'],409,'شناسه دسته قبلاً برای عملیات دیگری استفاده شده است.');
            $replay=json_decode((string)($previous['report_impact_json']??''),true);
            check(is_array($replay) && isset($replay['total'],$replay['inserted']),500,'نتیجه ثبت‌شده دسته اکسل قابل بازیابی نیست.');
            return ['stats'=>$replay,'replay'=>true];
        }
    }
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
    if ($requestKey!==null) {
        query('INSERT INTO excel_import_batches(id,request_key,filename,mode,row_scope,actor_id,total_rows,leads_created,leads_updated,followups_created,followups_deduped,needs_review,error_count,report_impact_json) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',[
            uuid(),$requestKey,mb_substr($body['filename']??'',0,250),$mode,'lead_only',$actor['id'],$stats['total'],$stats['inserted'],$stats['updated'],0,0,0,$stats['errors'],json_encode($stats,JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR)
        ]);
    }
    eventLog('excel.'.$mode,null,(string)count($rows));
    return compact('stats');
}
