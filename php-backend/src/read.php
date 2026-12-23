<?php
function advancedFilterConditions(array $params): array {
    if (!array_key_exists('filter', $params) || $params['filter'] === '') return ['', []];
    check(is_string($params['filter']) && strlen($params['filter']) <= 12000, 400, 'فیلتر پیشرفته نامعتبر یا بیش از حد بزرگ است.');
    try {
        $filter = json_decode($params['filter'], true, 16, JSON_THROW_ON_ERROR);
    } catch (JsonException) {
        throw new ApiFailure('ساختار فیلتر پیشرفته قابل خواندن نیست.', 400);
    }
    check(is_array($filter) && in_array($filter['join'] ?? null, ['and', 'or'], true), 400, 'ترکیب فیلتر پیشرفته معتبر نیست.');
    $groups = $filter['groups'] ?? null;
    check(is_array($groups) && array_is_list($groups) && count($groups) <= 8, 400, 'تعداد گروه‌های فیلتر معتبر نیست.');
    if (!$groups) return ['', []];

    $fields = [
        'fullName' => ['l.full_name', 'text'], 'companyName' => ['l.company_name', 'text'],
        'trackingCode' => ['l.tracking_key', 'text'], 'mobilePhone' => ['l.mobile_phone', 'text'],
        'landlinePhone' => ['l.landline_phone', 'text'], 'city' => ['l.city', 'text'],
        'province' => ['l.province', 'text'], 'leadSource' => ['l.lead_source', 'text'],
        'contactStage' => ['l.contact_stage', 'text'], 'priority' => ['l.priority', 'text'],
        'accountType' => ['l.account_type', 'text'], 'status' => ['l.status', 'text'],
        'tags' => ['l.tags', 'text'], 'neededProduct' => ['l.needed_product', 'text'],
        'projectAddress' => ['l.project_address', 'text'], 'assignedTo' => ['l.assigned_to', 'user'],
        'position' => ['l.position', 'text'], 'companyAddress' => ['l.company_address', 'text'],
        'projectStage' => ['l.project_stage', 'text'], 'projectUsage' => ['l.project_usage', 'text'],
        'floorsCount' => ['l.floors_count', 'text'], 'unitsCount' => ['l.units_count', 'text'],
        'areaSqm' => ['l.area_sqm', 'text'], 'paymentTerms' => ['l.payment_terms', 'text'],
        'description' => ['l.description', 'text'], 'nextAction' => ['l.next_action', 'text'],
        'nextActionDate' => ['l.next_action_date', 'date'],
        'lastFollowupMethod' => ['(SELECT f.contact_method FROM followups f WHERE f.lead_id=l.id ORDER BY f.created_at DESC,f.id DESC LIMIT 1)', 'text'],
        'lastFollowupOutcome' => ['(SELECT f.outcome FROM followups f WHERE f.lead_id=l.id ORDER BY f.created_at DESC,f.id DESC LIMIT 1)', 'text'],
        'createdAt' => ['l.created_at', 'date'], 'updatedAt' => ['l.updated_at', 'date'],
    ];
    $totalRules = 0;
    $groupSql = [];
    $args = [];
    foreach ($groups as $group) {
        check(is_array($group) && in_array($group['join'] ?? null, ['and', 'or'], true), 400, 'گروه فیلتر معتبر نیست.');
        $rules = $group['rules'] ?? null;
        check(is_array($rules) && array_is_list($rules) && count($rules) > 0 && count($rules) <= 12, 400, 'تعداد شرط‌های گروه فیلتر معتبر نیست.');
        $ruleSql = [];
        foreach ($rules as $rule) {
            check(is_array($rule), 400, 'شرط فیلتر معتبر نیست.');
            $fieldKey = $rule['field'] ?? null;
            check(is_string($fieldKey) && isset($fields[$fieldKey]), 400, 'فیلد فیلتر پشتیبانی نمی‌شود.');
            [$column, $kind] = $fields[$fieldKey];
            $operator = $rule['operator'] ?? null;
            $allowed = $kind === 'date' ? ['eq', 'before', 'after', 'empty', 'not_empty'] : ['eq', 'neq', 'contains', 'starts', 'empty', 'not_empty'];
            check(is_string($operator) && in_array($operator, $allowed, true), 400, 'عملگر فیلتر پشتیبانی نمی‌شود.');
            $totalRules++;
            check($totalRules <= 40, 400, 'تعداد کل شرط‌های فیلتر از حد مجاز بیشتر است.');
            if ($operator === 'empty') {
                $ruleSql[] = $kind === 'user' ? "$column IS NULL" : "($column IS NULL OR TRIM(CONVERT($column USING utf8mb4))='')";
                continue;
            }
            if ($operator === 'not_empty') {
                $ruleSql[] = $kind === 'user' ? "$column IS NOT NULL" : "($column IS NOT NULL AND TRIM(CONVERT($column USING utf8mb4))<>'')";
                continue;
            }
            $value = $rule['value'] ?? null;
            check(is_string($value) && trim($value) !== '' && mb_strlen($value) <= 200, 400, 'مقدار شرط فیلتر باید بین ۱ تا ۲۰۰ نویسه باشد.');
            $value = trim($value);
            if ($kind === 'date') {
                check((bool) preg_match('/^(\d{4})-(\d{2})-(\d{2})$/D', $value, $parts), 400, 'تاریخ فیلتر باید با قالب میلادی YYYY-MM-DD باشد.');
                check(checkdate((int) $parts[2], (int) $parts[3], (int) $parts[1]), 400, 'تاریخ فیلتر معتبر نیست.');
                $ruleSql[] = $operator === 'before' ? "DATE($column)<?" : ($operator === 'after' ? "DATE($column)>?" : "DATE($column)=?");
                $args[] = $value;
                continue;
            }
            if ($kind === 'user') {
                if ($value === 'unassigned' && $operator === 'eq') { $ruleSql[] = "$column IS NULL"; continue; }
                check(validId($value), 400, 'شناسه مسئول فیلتر معتبر نیست.');
                $ruleSql[] = $operator === 'neq' ? "($column IS NULL OR $column<>?)" : "$column=?";
                $args[] = strtolower($value);
                continue;
            }
            $expression = "LOWER(CONVERT($column USING utf8mb4))";
            if ($operator === 'contains') {
                $ruleSql[] = "LOCATE(LOWER(?),$expression)>0";
                $args[] = $value;
            } elseif ($operator === 'starts') {
                $ruleSql[] = "LEFT($expression,CHAR_LENGTH(?))=LOWER(?)";
                array_push($args, $value, $value);
            } else {
                $ruleSql[] = $operator === 'neq' ? "($column IS NULL OR $expression<>LOWER(?))" : "$expression=LOWER(?)";
                $args[] = $value;
            }
        }
        $groupSql[] = '('.implode($group['join'] === 'or' ? ' OR ' : ' AND ', $ruleSql).')';
    }
    return $groupSql ? ['('.implode($filter['join'] === 'or' ? ' OR ' : ' AND ', $groupSql).')', $args] : ['', []];
}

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
    [$advancedSql, $advancedArgs] = advancedFilterConditions($params);
    if ($advancedSql !== '') { $where[] = $advancedSql; array_push($args, ...$advancedArgs); }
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
