<?php
function management():array {
    global $method,$path,$settings,$rights,$body,$actor,$contract;
    if ($method==='GET' && $path==='/api/users') {
        check($rights['reports'],403);
        return ['data'=>query("SELECT id,name,email,phone,role,status,avatar,
            (SELECT COUNT(*) FROM leads WHERE assigned_to=u.id AND status='active') assignedCount,
            (SELECT COUNT(*) FROM leads WHERE assigned_to=u.id AND status='active' AND next_action_date<?) overdueCount,
            (SELECT COUNT(*) FROM followup_logs WHERE user_id=u.id) loggedCount FROM users u ORDER BY name",[today()])->fetchAll()];
    }
    if ($method==='GET' && $path==='/api/activity') {
        check($rights['reports'],403);
        $args=empty($_GET['kind'])?[]:[$_GET['kind']];
        $from=' FROM crm_activity a LEFT JOIN users u ON u.id=a.actor_id'.($args?' WHERE a.kind=?':'');
        [$pagination,$limit]=paging(query('SELECT COUNT(*)'.$from,$args)->fetchColumn());
        $data=query("SELECT a.id,a.kind,a.label,a.detail,u.name actorName,a.lead_id leadId,a.meta,CONCAT(REPLACE(a.created_at,' ','T'),'Z') createdAt".$from.' ORDER BY a.created_at DESC,a.id DESC'.$limit,$args)->fetchAll();
        return compact('data','pagination');
    }
    check($rights['manage'],403);
    if ($path==='/api/workspace' && $method==='PATCH') {
        if (!empty($body['resetConfig'])) $settings['config']=$contract['defaultSettings']['config'];
        foreach ($settings as $key=>$value) {
            if (!isset($body[$key])) continue;
            if ($key!=='config') {
                check(is_bool($body[$key]));
                $settings[$key]=$body[$key];
                continue;
            }
            foreach ($body['config'] as $section=>$patch) {
                check(isset($value[$section]) && is_array($patch));
                foreach ($patch as $field=>$new) {
                    check(isset($value[$section][$field]) && gettype($new)===gettype($value[$section][$field]));
                    if (is_array($new)) {
                        check(count(array_filter($new,'is_string'))===count($new));
                        check($field==='labels' || array_is_list($new));
                        if ($field==='required') check(!array_diff($new,array_column($contract['exportColumns'],0)));
                    }
                    if ($field==='trackingPrefix') check(mb_strlen($new)<=32);
                    $settings['config'][$section][$field]=$new;
                }
            }
        }
        query("INSERT INTO crm_settings(id,config) VALUES('main',?) ON DUPLICATE KEY UPDATE config=VALUES(config)",[json_encode($settings,JSON_THROW_ON_ERROR)]);
        return eventLog('settings.edit')+compact('settings');
    }
    if ($path==='/api/users' && in_array($method,['POST','PATCH'])) {
        $new=$method==='POST';
        foreach (['email','name','status','role'] as $field) check(isset($body[$field]) && is_string($body[$field]));
        check($new || (isset($body['id']) && is_string($body['id']) && validId($body['id'])));
        check(!isset($body['phone']) || is_string($body['phone']));
        check(!isset($body['password']) || is_string($body['password']));
        $id=$new?uuid():$body['id'];
        $email=strtolower(trim($body['email']));
        $name=trim($body['name']);
        $status=$body['status'];
        $role=$body['role'];
        check(filter_var($email,FILTER_VALIDATE_EMAIL)!==false && $name!=='' && in_array($role,['ceo','sales_rep','sales_manager'],true) && in_array($status,['active','inactive'],true));
        check($id!==$actor['id'] || ($status==='active' && $role==='ceo'));
        if (!$new) check((bool)query('SELECT id FROM users WHERE id=?',[$id])->fetchColumn(),404);
        query(($new?'INSERT INTO users SET ':'UPDATE users SET ').'name=?,email=?,role=?,status=?,phone=?'.($new?',id=?':' WHERE id=?'),[$name,$email,$role,$status,$body['phone']??null,$id]);
        if ($id!==$actor['id']) query('DELETE FROM auth_sessions WHERE user_id=?',[$id]);
        if ($status==='inactive') query("UPDATE leads SET assigned_to=NULL,updated_at=NOW(3) WHERE assigned_to=?",[$id]);
        if (isset($body['password'])) credentials($id,$body['password']);
        return eventLog($new?'team.create':'team.edit');
    }
    check($path==='/api/uuids',404);
    if ($method==='GET') return records(false,true);
    check($method==='POST',405);
    switch ($body['action']??'') {
        case 'validate':
            $id=strtolower($body['uuid']??'');
            $valid=validId($id);
            $exists=$valid && query('SELECT id FROM leads WHERE id=?',[$id])->fetchColumn();
            return compact('valid','exists')+['leadId'=>$exists?$id:null,'message'=>!$valid?'نامعتبر':($exists?'ثبت شده':'آزاد')];
        case 'generate':
            $items=[];
            for ($index=0;$index<min(100,(int)$body['count']);$index++) $items[]=['uuid'=>uuid(),'trackingCode'=>tracking()];
            return compact('items');
        case 'reassign_tracking':
            $id=$body['leadId'];
            saveLead(['trackingCode'=>$body['trackingCode']],lead($id),null,lead($id)['status']);
            return eventLog('lead.edit',$id);
        case 'backfill_tracking':
            $ids=query('SELECT id FROM leads WHERE tracking_key IS NULL LIMIT 2001')->fetchAll(PDO::FETCH_COLUMN);
            check(count($ids)<=2000,413);
            foreach ($ids as $id) {
                $row=lead($id);
                saveLead(['trackingCode'=>tracking()],$row,null,$row['status']);
            }
            return eventLog('lead.edit',null,(string)count($ids));
    }
    throw new ApiFailure('عملیات نامعتبر',400);
}
