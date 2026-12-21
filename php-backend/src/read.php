<?php
function conditions(array $params,bool $registry=false):array {
    $where=[scopeSql()];
    $args=[];
    // Explicit selected IDs (used by "export selected records"); every ID is validated and scoped by scopeSql().
    if (!empty($params['ids'])) {
        $idList = is_array($params['ids']) ? $params['ids'] : explode(',', (string) $params['ids']);
        $idList = array_values(array_filter(array_map('trim', $idList), 'validId'));
        if ($idList) {
            $where[] = 'l.id IN ('.implode(',', array_fill(0, count($idList), '?')).')';
            array_push($args, ...$idList);
        } else {
            $where[] = '0=1';
        }
    }
    $scope=$params['scope']??'';
    if (!$registry) $where[]=$scope==='archive'?"l.status='archived'":"l.status!='archived'";
    if ($scope==='unassigned') $where[]='l.assigned_to IS NULL';
    foreach (['scope'=>'status','assignedTo'=>'assigned_to','priority'=>'priority','stage'=>'contact_stage','accountType'=>'account_type'] as $key=>$field) {
        $items=explode(',',$params[$key]??'');
        $groups=[];
        foreach ($items as $item) {
            if ($item==='' || ($key==='scope' && !in_array($item,['won','lost'],true))) continue;
            if (in_array($item,['__empty','unassigned'],true)) $groups[]="l.$field IS NULL";
            else { $groups[]="l.$field=?"; $args[]=$item; }
        }
        if ($groups) $where[]='('.implode(' OR ',$groups).')';
    }
    if ($term=trim($params['search']??'')) {
        $groups=[];
        foreach (['id','full_name','company_name','tracking_code','mobile_phone','landline_phone','city','needed_product','project_address'] as $field) {
            $groups[]="LOCATE(?,CONVERT(l.$field USING utf8mb4))>0";
            $args[]=latin($term);
        }
        $where[]='('.implode(' OR ',$groups).')';
    }
    if ($queue=$params['queue']??'') {
        $where[]="l.status='active'";
        if ($queue==='none') $where[]='l.next_action_date IS NULL';
        elseif ($queue!=='all') {
            $op=match($queue){'today'=>'=','overdue'=>'<','upcoming'=>'>',default=>throw new ApiFailure('صف نامعتبر',400)};
            $where[]="l.next_action_date $op ?";
            $args[]=today();
        }
    }
    return [implode(' AND ',$where),$args];
}
function paging(int $total):array {
    $limit=min(100,max(1,(int)($_GET['limit']??12)));
    $page=min(500000,max(1,(int)($_GET['page']??1)));
    $totalPages=max(1,(int)ceil($total/$limit));
    return [compact('total','page','limit','totalPages')," LIMIT $limit OFFSET ".(($page-1)*$limit)];
}
function records(bool $export,bool $registry):array {
    global $rights,$settings;
    if ($export) check($rights['export'] || (isset($_GET['template']) && ($rights['import'] || $rights['sync'])),403);
    if ($export && isset($_GET['template'])) return ['data'=>[]];
    [$where,$args]=conditions($_GET,$registry);
    $total=(int)query("SELECT COUNT(*) FROM leads l WHERE $where",$args)->fetchColumn();
    if ($export && isset($_GET['preview'])) return compact('total');
    if (($_GET['select']??'')==='ids') return ['ids'=>query("SELECT l.id FROM leads l WHERE $where LIMIT 2000",$args)->fetchAll(PDO::FETCH_COLUMN),'total'=>$total,'truncated'=>$total>2000];
    [$pagination,$limit]=paging($total);
    if ($export) { check($total<=10000,413,'برای خروجی حداکثر ۱۰۰۰۰ ردیف انتخاب کنید.'); $limit=' LIMIT 10001'; }
    $order=isset($_GET['queue'])?'l.next_action_date,':'';
    $data=query(fieldsSql().$where." ORDER BY ".$order."l.updated_at DESC,l.id DESC".$limit,$args)->fetchAll();
    check(count($data)<=10000,413);
    $result=compact('data','pagination');
    if ($registry) {
        $stats=query("SELECT COUNT(*) totalLeads, COUNT(*)-COUNT(tracking_key) missingTracking,(SELECT COUNT(*) FROM users) totalUsers,(SELECT COUNT(*) FROM followup_logs) totalReports,(SELECT COUNT(*) FROM lead_comments) totalComments FROM leads")->fetch();
        $result['stats']=$stats+['prefix'=>$settings['config']['excel']['trackingPrefix']];
    }
    return $result;
}
function dashboard():array {
    $scope=scopeSql();
    $date=today();
    $summary=query("SELECT COUNT(IF(status!='archived',1,NULL)) total,COUNT(IF(status='archived',1,NULL)) archived,
        COUNT(IF(status='won',1,NULL)) won,COUNT(IF(status='lost',1,NULL)) lost,
        COUNT(IF(status='active' AND assigned_to IS NULL,1,NULL)) unassigned,
        COUNT(IF(status='active' AND next_action_date=?,1,NULL)) today,
        COUNT(IF(status='active' AND next_action_date<?,1,NULL)) overdue,
        COUNT(IF(status='active' AND next_action_date>?,1,NULL)) upcoming,
        COUNT(IF(status='active' AND next_action_date IS NULL,1,NULL)) undated FROM leads l WHERE $scope",[$date,$date,$date])->fetch();
    $summary=array_map('intval',$summary);
    $logs=" FROM followup_logs f JOIN leads l ON l.id=f.lead_id WHERE $scope";
    $summary['reports']=(int)query('SELECT COUNT(*)'.$logs)->fetchColumn();
    $counts=query('SELECT DATE(f.created_at+INTERVAL 210 MINUTE) day,COUNT(*)'.$logs.' AND f.created_at>NOW()-INTERVAL 31 DAY GROUP BY day')->fetchAll(PDO::FETCH_KEY_PAIR);
    $series=[];
    for ($i=29;$i>=0;$i--) {
        $day=gmdate('Y-m-d',time()+12600-86400*$i);
        $series[]=['day'=>$day,'count'=>(int)($counts[$day]??0)];
    }
    $summary['todayDate']=$day;
    $stages=query("SELECT contact_stage stage,COUNT(*) count FROM leads l WHERE $scope AND status!='archived' GROUP BY contact_stage")->fetchAll();
    $recent=query(fieldsSql().$scope." AND l.status!='archived' ORDER BY l.updated_at DESC LIMIT 5")->fetchAll();
    $queue=query(fieldsSql().$scope." AND l.status='active' AND l.next_action_date IS NOT NULL ORDER BY l.next_action_date=? DESC,l.next_action_date LIMIT 4",[$date])->fetchAll();
    return compact('summary','series','stages','recent','queue');
}
