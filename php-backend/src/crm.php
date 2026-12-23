<?php
declare(strict_types=1);
require __DIR__.'/leads.php';
require __DIR__.'/read.php';
require __DIR__.'/management.php';
require __DIR__.'/import.php';
require __DIR__.'/rbac.php';
require __DIR__.'/reports.php';
require __DIR__.'/cases.php';
require __DIR__.'/activities.php';
require __DIR__.'/followups.php';
require __DIR__.'/excel_integrated.php';
require __DIR__.'/sms.php';
function validId($value):bool {
    return is_string($value) && preg_match('/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/Di',$value);
}
function crm():array {
    global $actor,$settings,$rights,$method,$path,$body;
    foreach (['rbacDispatch', 'activitiesDispatch', 'followupsDispatch', 'excelIntegratedDispatch', 'smsDispatch', 'caseDispatch'] as $handler) {
        $handled = $handler($method, $path, $body);
        if ($handled !== null) return $handled;
    }
    switch ($method.' '.$path) {
        case 'GET /api/workspace': return ['user'=>$actor,'settings'=>$settings,'rights'=>$rights,'profiles'=>[$actor]];
        case 'GET /api/stats': return dashboard();
        case 'GET /api/auth/me': return ['user'=>$actor,'rights'=>$rights];
        case 'GET /api/reports': return reportSummary();
        case 'GET /api/reports/personal': return personalReportSummary();
        case 'GET /api/reports/management': return managementReportSummary();
        case 'GET /api/leads': return records(false,false);
        case 'GET /api/leads/export': return records(true,false);
        case 'POST /api/leads/import': return importRows();
        // Keep the established endpoint used by older clients while routing all
        // bulk actions through the audited, per-lead authorization workflow.
        case 'POST /api/leads/batch': return bulkLeads($body);
        case 'POST /api/leads':
            check($rights['create'],403);
            $custom=trim($body['id']??'');
            check($custom==='' || (validId($custom) && $settings['config']['excel']['allowCustomUuidOnCreate']));
            $id=saveLead($body,null,$custom===''?null:strtolower($custom));
            saveCaseExtras($id,$body);
            touchActivity($id);
            return eventLog('lead.create',$id)+['data'=>leadAfterAuthorizedMutation($id)];
    }
    if (!preg_match('~^/api/leads/([^/]+)(/comments|/followup)?$~D',$path,$matches)) return management();
    $id=$matches[1];
    check(validId($id));
    $data=lead($id);
    $suffix=$matches[2]??'';
    $stamp="CONCAT(REPLACE(f.created_at,' ','T'),'Z') createdAt";
    if ($method==='GET' && !$suffix) {
        $offset=(max(1,min(500000,(int)($_GET['page']??1)))-1)*20;
        $rows=query("SELECT f.id,f.call_outcome callOutcome,f.stage_at_time stageAtTime,f.notes,f.next_action nextAction,f.next_action_date nextActionDate,$stamp,u.name userName FROM followup_logs f LEFT JOIN users u ON u.id=f.user_id WHERE f.lead_id=? ORDER BY f.created_at DESC,f.id DESC LIMIT 21 OFFSET $offset",[$id])->fetchAll();
        return ['data'=>$data,'followups'=>array_slice($rows,0,20),'hasMore'=>count($rows)>20];
    }
    if ($method==='GET' && $suffix==='/comments')
        return ['data'=>query("SELECT f.id,f.lead_id leadId,f.report_id reportId,f.body,$stamp,u.name userName,u.role userRole FROM lead_comments f LEFT JOIN users u ON u.id=f.user_id WHERE f.lead_id=? ORDER BY f.created_at,f.id",[$id])->fetchAll()];
    check($data['status']!=='archived',409);
    if ($method==='DELETE' && !$suffix) {
        check($rights['archive'],403);
        saveLead([],$data,null,'archived');
        $archivedAfter=lead($id);
        recordLeadHistory($data,$archivedAfter,$actor['id']);
        return eventLog('lead.archive',$id);
    }
    if ($method==='PUT' && !$suffix) {
        check(($body['version']??null)===$data['updatedAt'],409,'پرونده تغییر کرده است؛ دوباره باز کنید.');
        saveLead($body,$data);
        saveCaseExtras($id,$body);
        $editedAfter=leadAfterAuthorizedMutation($id);
        recordLeadHistory($data,$editedAfter,$actor['id']);
        return eventLog('lead.edit',$id)+['data'=>$editedAfter];
    }
    check($method==='POST',405);
    if ($suffix==='/comments') {
        $report=$body['reportId']??null;
        $text=trim($body['body']??'');
        check($text!=='' && mb_strlen($text)<=8000);
        if ($report!==null) check((bool)query('SELECT 1 FROM followup_logs WHERE id=? AND lead_id=?',[$report,$id])->fetchColumn());
        query('INSERT INTO lead_comments(id,lead_id,user_id,report_id,body) VALUES(?,?,?,?,?)',[uuid(),$id,$actor['id'],$report,$text]);
        touchActivity($id);
        return eventLog('lead.comment',$id);
    }
    check($suffix==='/followup',404);
    $request=$body['requestId']??null;
    check(validId($request) && trim($body['callOutcome']??'')!=='');
    if (query('SELECT 1 FROM followup_logs WHERE id=? AND lead_id=? AND user_id=?',[$request,$id,$actor['id']])->fetchColumn()) return ['message'=>'قبلاً ثبت شده است.'];
    $changes=array_intersect_key($body,array_flip(['nextAction','nextActionDate','lostReason']));
    $changes['contactStage']=$body['stageAtTime']?:$data['contactStage'];
    check(!$settings['requireFollowupDate'] || !empty($changes['nextActionDate']));
    saveLead($changes,$data);
    $after=lead($id);
    recordLeadHistory($data,$after,$actor['id']);
    query('INSERT INTO followup_logs(id,lead_id,user_id,call_outcome,stage_at_time,notes,next_action,next_action_date) VALUES(?,?,?,?,?,?,?,?)',[$request,$id,$actor['id'],$body['callOutcome'],$after['contactStage'],$body['notes']??null,$after['nextAction'],$after['nextActionDate']]);
    touchActivity($id);
    return eventLog('report.create',$id);
}
function batch():array {
    global $body,$rights,$settings;
    $action=$body['action']??'';
    $map=['assign'=>'assignedTo','stage'=>'contactStage','entity'=>'accountType','priority'=>'priority'];
    $archive=in_array($action,['archive','restore'],true);
    check($archive || isset($map[$action]));
    check($rights[$archive?'archive':'assign'],403);
    $value=$body['value']??null;
    if ($action==='stage' || $action==='priority') check(in_array($value,$settings['config']['forms'][$action==='stage'?'contactStages':'priorities'],true));
    $ids=$body['ids']??[];
    if (!empty($body['filters'])) {
        parse_str($body['filters'],$params);
        check((bool)array_intersect_key($params,array_flip(['scope','queue','search','assignedTo','stage','priority','accountType'])));
        [$where,$args]=conditions($params);
        $ids=query("SELECT l.id FROM leads l WHERE $where LIMIT 2001",$args)->fetchAll(PDO::FETCH_COLUMN);
    }
    check(is_array($ids) && count($ids)>0 && count($ids)<=2000);
    foreach ($ids as $id) {
        $row=lead($id);
        check(($row['status']==='archived')===($action==='restore'),409);
        saveLead($archive?[]:[$map[$action]=>$value],$row,null,$action==='archive'?'archived':null);
    }
    return eventLog('lead.'.($archive || in_array($action,['assign','stage'])?$action:'edit'),null,(string)count($ids));
}
