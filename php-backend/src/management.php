<?php
function management():array {
    global $method,$path,$settings,$rights,$body,$actor,$contract;
    if ($method==='GET' && $path==='/api/users') {
        check($rights['reports'],403);
        $uWhere = ($actor['dataScope'] ?? 'all') === 'all' ? '1' : userIdsSqlCondition('u.id', $actor['scopeUserIds'] ?? [$actor['id']]);
        $extraSelect = rbacReady() ? ',u.team_id teamId,t.name teamName,u.manager_id managerId,m.name managerName,u.role_scope roleScope' : '';
        $extraJoin = rbacReady() ? ' LEFT JOIN teams t ON t.id=u.team_id LEFT JOIN users m ON m.id=u.manager_id' : '';
        return ['data'=>query("SELECT u.id,u.name,u.email,u.phone,u.role,u.status,u.avatar{$extraSelect},
            (SELECT COUNT(*) FROM leads l WHERE l.assigned_to=u.id AND l.status='active' AND ".scopeSqlFor('l').") assignedCount,
            (SELECT COUNT(*) FROM leads l WHERE l.assigned_to=u.id AND l.status='active' AND l.next_action_date<? AND ".scopeSqlFor('l').") overdueCount,
            (SELECT COUNT(*) FROM followup_logs f JOIN leads l ON l.id=f.lead_id WHERE f.user_id=u.id AND ".scopeSqlFor('l').") loggedCount FROM users u{$extraJoin} WHERE {$uWhere} ORDER BY u.name",[today()])->fetchAll()];
    }
    if ($method==='GET' && $path==='/api/activity') {
        check($rights['reports'],403);
        $args=empty($_GET['kind'])?[]:[$_GET['kind']];
        $from=' FROM crm_activity a LEFT JOIN users u ON u.id=a.actor_id LEFT JOIN leads l ON l.id=a.lead_id WHERE '.scopeSqlFor('a','actor_id').' AND (a.lead_id IS NULL OR '.scopeSqlFor('l').')'.($args?' AND a.kind=?':'');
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
        check(filter_var($email,FILTER_VALIDATE_EMAIL)!==false && $name!=='' && validRoleKey($role) && in_array($status,['active','inactive'],true));
        check($id!==$actor['id'] || ($status==='active' && in_array($role,['ceo','system_admin'],true)));
        $before = $new ? null : query('SELECT id,name,email,role,status,phone FROM users WHERE id=?',[$id])->fetch();
        if (!$new) check((bool)$before,404);
        query(($new?'INSERT INTO users SET ':'UPDATE users SET ').'name=?,email=?,role=?,status=?,phone=?'.($new?',id=?':' WHERE id=?'),[$name,$email,$role,$status,$body['phone']??null,$id]);
        if (rbacReady()) {
            $teamId = array_key_exists('teamId',$body) ? (($body['teamId']?:null)) : null;
            $managerId = array_key_exists('managerId',$body) ? (($body['managerId']?:null)) : null;
            $roleScope = array_key_exists('roleScope',$body) ? (($body['roleScope']?:null)) : null;
            if (array_key_exists('teamId',$body)) {
                if ($teamId!==null) { check(is_string($teamId) && validId($teamId),400); check((bool)query('SELECT 1 FROM teams WHERE id=?',[$teamId])->fetchColumn(),400,'تیم یافت نشد.'); }
                query('UPDATE users SET team_id=? WHERE id=?',[$teamId,$id]);
            }
            if (array_key_exists('managerId',$body)) {
                if ($managerId!==null) { check(is_string($managerId) && validId($managerId) && $managerId!==$id,400); check((bool)query("SELECT 1 FROM users WHERE id=? AND status='active'",[$managerId])->fetchColumn(),400,'مدیر مستقیم فعال نیست.'); managerChainIsAcyclic($id, $managerId); }
                query('UPDATE users SET manager_id=? WHERE id=?',[$managerId,$id]);
            }
            if (array_key_exists('roleScope',$body)) {
                if ($roleScope!==null) check(in_array($roleScope,['self','team','unit','all'],true),400,'محدوده دسترسی نامعتبر است.');
                query('UPDATE users SET role_scope=? WHERE id=?',[$roleScope,$id]);
            }
        }
        if ($id!==$actor['id']) query('DELETE FROM auth_sessions WHERE user_id=?',[$id]);
        if ($status==='inactive') {
            $transferTo = isset($body['transferTo']) && is_string($body['transferTo']) && $body['transferTo']!=='' ? $body['transferTo'] : null;
            if ($transferTo!==null) {
                check(validId($transferTo) && $transferTo!==$id,400);
                check((bool)query("SELECT 1 FROM users WHERE id=? AND status='active'",[$transferTo])->fetchColumn(),400,'کاربر مقصد انتقال فعال نیست.');
            }
            query('UPDATE leads SET assigned_to=?,updated_at=NOW(3) WHERE assigned_to=?',[$transferTo,$id]);
            if (caseTableReady('followups')) query("UPDATE followups SET owner_id=?,updated_at=NOW(3) WHERE owner_id=? AND status='scheduled'",[$transferTo,$id]);
        }
        if (isset($body['password'])) credentials($id,$body['password']);
        logAccessAudit($id, $new ? 'user.create' : 'user.edit', $before, ['name'=>$name,'email'=>$email,'role'=>$role,'status'=>$status,'teamId'=>$body['teamId']??null,'managerId'=>$body['managerId']??null,'roleScope'=>$body['roleScope']??null], isset($body['reason']) ? (string)$body['reason'] : null);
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
