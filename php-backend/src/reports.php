<?php
declare(strict_types=1);

// Sales report (GET /api/reports). Read-only; requires $rights['reports'] (ceo, sales_manager).
// Definitions are documented in the response under "definitions" and in docs/API_CONTRACT.md.
// Dates: query parameters from/to are Gregorian YYYY-MM-DD interpreted in Asia/Tehran (UTC+03:30, no DST).
// Stored timestamps are UTC; the day boundaries are converted to UTC before comparison.

const REPORT_MAX_DAYS = 366;
const REPORT_TZ = 'Asia/Tehran';

function reportDay(string $value): DateTimeImmutable {
    check((bool) preg_match('/\A\d{4}-\d{2}-\d{2}\z/D', $value), 400, 'تاریخ باید به صورت YYYY-MM-DD (میلادی) باشد.');
    [$year, $month, $day] = array_map('intval', explode('-', $value));
    check(checkdate($month, $day, $year), 400, 'تاریخ گزارش نامعتبر است.');
    return new DateTimeImmutable(sprintf('%04d-%02d-%02d 00:00:00', $year, $month, $day), new DateTimeZone(REPORT_TZ));
}

function reportUtc(DateTimeImmutable $moment): string {
    return $moment->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d H:i:s');
}

function reportSummary(): array {
    global $rights, $contract;
    check($rights['reports'], 403, 'دسترسی به گزارش‌ها برای نقش فعلی فعال نیست.');

    $tz = new DateTimeZone(REPORT_TZ);
    $today = new DateTimeImmutable('today', $tz);
    $from = reportDay((string) ($_GET['from'] ?? $today->modify('-29 days')->format('Y-m-d')));
    $to = reportDay((string) ($_GET['to'] ?? $today->format('Y-m-d')));
    check($from <= $to, 400, 'تاریخ شروع نباید بعد از تاریخ پایان باشد.');
    check((int) $from->diff($to)->format('%a') < REPORT_MAX_DAYS, 400, 'بازه گزارش حداکثر ۳۶۶ روز است.');
    $start = reportUtc($from);
    $stop = reportUtc($to->modify('+1 day'));

    $member = (string) ($_GET['assignedTo'] ?? 'all');
    $status = (string) ($_GET['status'] ?? 'all');
    check(in_array($status, ['all', 'active', 'won', 'lost'], true), 400, 'وضعیت انتخاب‌شده معتبر نیست.');

    // Lead-level base filter (no date). Archived leads are always excluded from report counts.
    $clauses = [scopeSql(), "l.status!='archived'"];
    $args = [];
    if ($member === 'unassigned') {
        $clauses[] = 'l.assigned_to IS NULL';
    } elseif ($member !== 'all' && $member !== '') {
        check(validId($member), 400, 'مسئول انتخاب‌شده معتبر نیست.');
        $clauses[] = 'l.assigned_to=?';
        $args[] = strtolower($member);
    }
    if ($status !== 'all') {
        $clauses[] = 'l.status=?';
        $args[] = $status;
    }
    $base = implode(' AND ', $clauses);
    $leadRange = 'l.created_at>=? AND l.created_at<?';
    $logRange = 'f.created_at>=? AND f.created_at<?';
    $fromLeads = [...$args, $start, $stop];

    $totals = query(
        "SELECT COUNT(*) leads, COALESCE(SUM(l.status='active'),0) active, COALESCE(SUM(l.status='won'),0) won, COALESCE(SUM(l.status='lost'),0) lost, COALESCE(SUM(l.assigned_to IS NULL),0) unassigned FROM leads l WHERE $base AND $leadRange",
        $fromLeads
    )->fetch();
    $reports = (int) query(
        "SELECT COUNT(*) FROM followup_logs f JOIN leads l ON l.id=f.lead_id WHERE $base AND $logRange",
        [...$args, $start, $stop]
    )->fetchColumn();

    // Funnel: current contact stage of leads created in range (snapshot, not historical transitions).
    $stageCounts = [];
    foreach (query("SELECT l.contact_stage stage, COUNT(*) count FROM leads l WHERE $base AND $leadRange GROUP BY l.contact_stage", $fromLeads)->fetchAll() as $row) {
        $stageCounts[$row['stage'] ?? ''] = (int) $row['count'];
    }
    $funnel = [];
    foreach ($contract['stages'] as $stage) {
        $funnel[] = ['stage' => $stage, 'count' => $stageCounts[$stage] ?? 0];
        unset($stageCounts[$stage]);
    }
    foreach ($stageCounts as $stage => $count) {
        $funnel[] = ['stage' => $stage === '' ? null : $stage, 'count' => $count];
    }

    $outcomes = array_map(
        fn($row) => ['outcome' => $row['outcome'], 'count' => (int) $row['count']],
        query("SELECT f.call_outcome outcome, COUNT(*) count FROM followup_logs f JOIN leads l ON l.id=f.lead_id WHERE $base AND $logRange GROUP BY f.call_outcome ORDER BY count DESC LIMIT 20", [...$args, $start, $stop])->fetchAll()
    );

    // Daily report counts in Tehran calendar days (UTC+03:30 fixed offset), zero-filled.
    $dayCounts = [];
    foreach (query("SELECT DATE(f.created_at + INTERVAL 210 MINUTE) day, COUNT(*) count FROM followup_logs f JOIN leads l ON l.id=f.lead_id WHERE $base AND $logRange GROUP BY day", [...$args, $start, $stop])->fetchAll() as $row) {
        $dayCounts[(string) $row['day']] = (int) $row['count'];
    }
    $series = [];
    for ($day = $from; $day <= $to; $day = $day->modify('+1 day')) {
        $key = $day->format('Y-m-d');
        $series[] = ['day' => $key, 'count' => $dayCounts[$key] ?? 0];
    }

    // Per-member metrics. Leads are attributed to their current assignee.
    $byAssignee = [];
    foreach (query("SELECT l.assigned_to userId, COUNT(*) leads, COALESCE(SUM(l.status='won'),0) won, COALESCE(SUM(l.status='lost'),0) lost FROM leads l WHERE $base AND $leadRange GROUP BY l.assigned_to", $fromLeads)->fetchAll() as $row) {
        $byAssignee[$row['userId'] ?? ''] = $row;
    }
    $byReporter = [];
    foreach (query("SELECT f.user_id userId, COUNT(*) reports FROM followup_logs f JOIN leads l ON l.id=f.lead_id WHERE $base AND $logRange GROUP BY f.user_id", [...$args, $start, $stop])->fetchAll() as $row) {
        $byReporter[$row['userId'] ?? ''] = (int) $row['reports'];
    }
    $memberRows = [];
    $people = query("SELECT id, name, role FROM users WHERE status='active' ORDER BY name LIMIT 200")->fetchAll();
    foreach ($people as $person) {
        if ($member !== 'all' && $member !== 'unassigned' && $member !== '' && strtolower($member) !== $person['id']) continue;
        $memberRows[] = memberRow($person['id'], $person['name'], $person['role'], $byAssignee[$person['id']] ?? null, $byReporter[$person['id']] ?? 0);
    }
    if ($member === 'all' || $member === 'unassigned' || $member === '') {
        $memberRows[] = memberRow(null, 'بدون مسئول', null, $byAssignee[''] ?? null, $byReporter[''] ?? 0);
    }

    $overdue = (int) query("SELECT COUNT(*) FROM leads l WHERE $base AND $leadRange AND l.status='active' AND l.next_action_date IS NOT NULL AND l.next_action_date<>'' AND l.next_action_date < ?", [...$args, $start, $stop, today()])->fetchColumn();
    $sources = array_map(
        fn($row) => ['source' => $row['source'] === '' ? 'نامشخص' : $row['source'], 'count' => (int) $row['count']],
        query("SELECT COALESCE(NULLIF(TRIM(l.lead_source),''),'نامشخص') source, COUNT(*) count FROM leads l WHERE $base AND $leadRange GROUP BY source ORDER BY count DESC LIMIT 20", $fromLeads)->fetchAll()
    );
    $transitions = [];
    if (caseTableReady('lead_stage_events')) {
        $transitions = array_map(
            fn($row) => ['fromStage' => $row['fromStage'], 'toStage' => $row['toStage'], 'count' => (int) $row['count']],
            query("SELECT e.from_stage fromStage,e.to_stage toStage,COUNT(*) count FROM lead_stage_events e JOIN leads l ON l.id=e.lead_id WHERE $base AND e.created_at>=? AND e.created_at<? GROUP BY e.from_stage,e.to_stage ORDER BY count DESC LIMIT 30", [...$args, $start, $stop])->fetchAll()
        );
    }

    $won = (int) ($totals['won'] ?? 0);
    $lost = (int) ($totals['lost'] ?? 0);
    $leadCount = (int) ($totals['leads'] ?? 0);
    return [
        'range' => ['from' => $from->format('Y-m-d'), 'to' => $to->format('Y-m-d'), 'timezone' => REPORT_TZ],
        'filters' => ['assignedTo' => $member === '' ? 'all' : $member, 'status' => $status],
        'empty' => $leadCount === 0 && $reports === 0,
        'totals' => [
            'leads' => $leadCount,
            'active' => (int) ($totals['active'] ?? 0),
            'won' => $won,
            'lost' => $lost,
            'unassigned' => (int) ($totals['unassigned'] ?? 0),
            'assigned' => max(0, $leadCount - (int) ($totals['unassigned'] ?? 0)),
            'overdue' => $overdue,
            'reports' => $reports,
            'converted' => $won,
            'closeRate' => $won + $lost > 0 ? round($won / ($won + $lost), 4) : null,
            'conversionRate' => $leadCount > 0 ? round($won / $leadCount, 4) : null,
        ],
        'funnel' => $funnel,
        'sources' => $sources,
        'transitions' => $transitions,
        'outcomes' => $outcomes,
        'series' => $series,
        'members' => $memberRows,
        'definitions' => [
            'leads' => 'پرونده‌های ایجادشده در بازه (بایگانی‌شده‌ها حذف می‌شوند).',
            'active' => 'پرونده‌های بازه با وضعیت فعال در لحظه گزارش.',
            'won, lost' => 'پرونده‌های بازه با وضعیت «عقد قرارداد» یا «از دست رفته» در لحظه گزارش.',
            'closeRate' => 'won ÷ (won + lost). اگر مجموع صفر باشد مقدار null است.',
            'conversionRate' => 'won ÷ leads (نرخ تبدیل از کل پرونده‌های ایجادشده در بازه).',
            'assigned' => 'leads − unassigned (پرونده‌های دارای مسئول فعلی).',
            'overdue' => 'پرونده‌های فعال با تاریخ اقدام بعدی شمسیِ گذشته نسبت به امروز تهران.',
            'sources' => 'توزیع منبع جذب (lead_source) پرونده‌های بازه؛ مقدار خالی «نامشخص».',
            'transitions' => 'جابه‌جایی‌های ثبت‌شده مرحله/وضعیت از جدول lead_stage_events (فقط پس از مهاجرت ۰۰۵ و ثبت تغییرات جدید).',
            'reports' => 'گزارش‌های پیگیری ثبت‌شده در بازه برای پرونده‌های دارای همین فیلترها.',
            'funnel' => 'مرحله ارتباط فعلی پرونده‌های ایجادشده در بازه (تصویر لحظه‌ای، نه تاریخچه تغییرات).',
            'members' => 'عملکرد هر کارشناس فعال: پرونده‌های بازه به مسئول فعلی و گزارش‌های ثبت‌شده توسط او.',
            'empty' => 'true یعنی در بازه و فیلترهای انتخابی هیچ پرونده یا گزارشی وجود ندارد.',
        ],
    ];
}

function memberRow(?string $id, string $name, ?string $role, ?array $assigned, int $reports): array {
    $won = (int) ($assigned['won'] ?? 0);
    $lost = (int) ($assigned['lost'] ?? 0);
    return [
        'userId' => $id,
        'name' => $name,
        'role' => $role,
        'leads' => (int) ($assigned['leads'] ?? 0),
        'won' => $won,
        'lost' => $lost,
        'reports' => $reports,
        'closeRate' => $won + $lost > 0 ? round($won / ($won + $lost), 4) : null,
    ];
}

function computeAvgFirstFollowup(string $leadBaseWhere, array $leadBaseArgs, string $start, string $stop): array {
    $leadsInRange = query(
        "SELECT l.id, l.created_at FROM leads l WHERE $leadBaseWhere AND l.created_at>=? AND l.created_at<?",
        [...$leadBaseArgs, $start, $stop]
    )->fetchAll();
    if (!$leadsInRange) {
        return [
            'valueHours' => null,
            'sampleSize' => 0,
            'excludedCount' => 0,
            'unit' => 'hour',
            'formula' => 'AVG(first_followup_at - lead.created_at) در ساعت، فقط برای پرونده‌هایی که حداقل یک پیگیری/فعالیت پس از ایجاد دارند.',
            'reason' => 'پرونده‌ای در بازه انتخاب‌شده ثبت نشده است.',
        ];
    }
    $ids = array_column($leadsInRange, 'id');
    $createdMap = [];
    foreach ($leadsInRange as $row) $createdMap[$row['id']] = strtotime($row['created_at'].' UTC');

    $firstMap = [];
    $ph = implode(',', array_fill(0, count($ids), '?'));
    foreach (query("SELECT lead_id, MIN(created_at) first_at FROM followup_logs WHERE lead_id IN ($ph) GROUP BY lead_id", $ids)->fetchAll() as $r) {
        $ts = strtotime($r['first_at'].' UTC');
        if (!isset($firstMap[$r['lead_id']]) || $ts < $firstMap[$r['lead_id']]) $firstMap[$r['lead_id']] = $ts;
    }
    if (caseTableReady('user_activities')) {
        foreach (query("SELECT lead_id, MIN(occurred_at) first_at FROM user_activities WHERE lead_id IN ($ph) GROUP BY lead_id", $ids)->fetchAll() as $r) {
            $ts = strtotime($r['first_at'].' UTC');
            if (!isset($firstMap[$r['lead_id']]) || $ts < $firstMap[$r['lead_id']]) $firstMap[$r['lead_id']] = $ts;
        }
    }
    if (caseTableReady('followups')) {
        foreach (query("SELECT lead_id, MIN(COALESCE(completed_at, created_at)) first_at FROM followups WHERE lead_id IN ($ph) GROUP BY lead_id", $ids)->fetchAll() as $r) {
            $ts = strtotime($r['first_at'].' UTC');
            if (!isset($firstMap[$r['lead_id']]) || $ts < $firstMap[$r['lead_id']]) $firstMap[$r['lead_id']] = $ts;
        }
    }

    $sumSeconds = 0;
    $sample = 0;
    $excluded = 0;
    foreach ($createdMap as $leadId => $createdTs) {
        if (!isset($firstMap[$leadId]) || $firstMap[$leadId] < $createdTs) {
            $excluded++;
            continue;
        }
        $sumSeconds += ($firstMap[$leadId] - $createdTs);
        $sample++;
    }
    if ($sample === 0) {
        return [
            'valueHours' => null,
            'sampleSize' => 0,
            'excludedCount' => $excluded,
            'unit' => 'hour',
            'formula' => 'AVG(first_followup_at - lead.created_at) در ساعت، فقط برای پرونده‌هایی که حداقل یک پیگیری/فعالیت پس از ایجاد دارند.',
            'reason' => 'هنوز هیچ پیگیری یا فعالیت معتبری پس از ایجاد برای پرونده‌های این بازه ثبت نشده است.',
        ];
    }
    return [
        'valueHours' => round(($sumSeconds / $sample) / 3600, 2),
        'sampleSize' => $sample,
        'excludedCount' => $excluded,
        'unit' => 'hour',
        'formula' => 'AVG(first_followup_at - lead.created_at) در ساعت، فقط برای پرونده‌هایی که حداقل یک پیگیری/فعالیت پس از ایجاد دارند.',
        'reason' => null,
    ];
}

function buildDetailedReport(bool $personalOnly): array {
    global $actor, $rights;
    if (!$personalOnly) {
        check(!empty($rights['reports']), 403, 'دسترسی به گزارش مدیریتی برای نقش فعلی فعال نیست.');
    }

    $tz = new DateTimeZone(REPORT_TZ);
    $today = new DateTimeImmutable('today', $tz);
    $todayJalali = today();
    $from = reportDay((string) ($_GET['from'] ?? $today->modify('-29 days')->format('Y-m-d')));
    $to = reportDay((string) ($_GET['to'] ?? $today->format('Y-m-d')));
    check($from <= $to, 400, 'تاریخ شروع نباید بعد از تاریخ پایان باشد.');
    check((int) $from->diff($to)->format('%a') < REPORT_MAX_DAYS, 400, 'بازه گزارش حداکثر ۳۶۶ روز است.');
    $start = reportUtc($from);
    $stop = reportUtc($to->modify('+1 day'));

    $status = (string) ($_GET['status'] ?? 'all');
    check(in_array($status, ['all', 'active', 'won', 'lost'], true), 400, 'وضعیت معتبر نیست.');
    $activityType = (string) ($_GET['activityType'] ?? 'all');
    if ($activityType !== 'all' && $activityType !== '') {
        check(in_array($activityType, ALLOWED_ACTIVITY_TYPES, true), 400, 'نوع فعالیت معتبر نیست.');
    } else {
        $activityType = 'all';
    }

    $targetUser = (string) ($_GET['userId'] ?? ($personalOnly ? $actor['id'] : ''));
    if ($personalOnly && $targetUser === '') $targetUser = $actor['id'];
    if ($targetUser !== '' && $targetUser !== 'all') {
        check(validId($targetUser), 400, 'شناسه کاربر نامعتبر است.');
        check(userInActorScope($targetUser), 403, 'اجازه مشاهده گزارش این کاربر را ندارید.');
    } else {
        $targetUser = 'all';
    }

    $teamId = (string) ($_GET['teamId'] ?? '');
    if ($teamId !== '' && $teamId !== 'all') {
        check(validId($teamId), 400, 'شناسه تیم نامعتبر است.');
        if (($actor['dataScope'] ?? 'self') !== 'all') {
            check(in_array($teamId, $actor['teamIds'] ?? [], true), 403, 'دسترسی به گزارش این تیم ندارید.');
        }
    } else {
        $teamId = 'all';
    }

    $roleFilter = (string) ($_GET['role'] ?? 'all');
    if ($roleFilter !== 'all' && $roleFilter !== '') {
        check(validRoleKey($roleFilter), 400, 'نقش انتخاب‌شده معتبر نیست.');
    } else {
        $roleFilter = 'all';
    }

    $clauses = [scopeSqlFor('l', 'assigned_to'), "l.status!='archived'"];
    $args = [];
    if ($personalOnly) {
        $clauses[] = 'l.assigned_to=?';
        $args[] = $targetUser;
    } elseif ($targetUser !== 'all') {
        $clauses[] = 'l.assigned_to=?';
        $args[] = $targetUser;
    }
    if ($status !== 'all') {
        $clauses[] = 'l.status=?';
        $args[] = $status;
    }
    if ($teamId !== 'all' && rbacReady()) {
        $clauses[] = 'l.assigned_to IN (SELECT id FROM users WHERE team_id=?)';
        $args[] = $teamId;
    }
    if ($roleFilter !== 'all') {
        $clauses[] = 'l.assigned_to IN (SELECT id FROM users WHERE role=?)';
        $args[] = $roleFilter;
    }
    $leadBase = implode(' AND ', $clauses);

    $leadTotals = query(
        "SELECT COUNT(*) total,
         COALESCE(SUM(l.assigned_to IS NOT NULL),0) assigned,
         COALESCE(SUM(l.assigned_to IS NULL),0) unassigned,
         COALESCE(SUM(l.status='active'),0) active,
         COALESCE(SUM(l.status='won'),0) converted,
         COALESCE(SUM(l.status='lost'),0) lost,
         COALESCE(SUM(NULLIF(TRIM(COALESCE(l.lead_source,'')),'') IS NULL),0) missingSource
         FROM leads l WHERE $leadBase AND l.created_at>=? AND l.created_at<?",
        [...$args, $start, $stop]
    )->fetch();

    $leadsTotal = (int) ($leadTotals['total'] ?? 0);
    $won = (int) ($leadTotals['converted'] ?? 0);
    $lost = (int) ($leadTotals['lost'] ?? 0);

    // Activities breakdown (occurred_at = زمان انجام vs created_at = زمان ثبت).
    $actByType = [];
    $actTotal = 0;
    if (caseTableReady('user_activities')) {
        $aClauses = [$leadBase, 'a.occurred_at>=?', 'a.occurred_at<?'];
        $aArgs = [...$args, $start, $stop];
        if ($activityType !== 'all') {
            $aClauses[] = 'a.activity_type=?';
            $aArgs[] = $activityType;
        }
        $aWhere = implode(' AND ', $aClauses);
        $actByType = array_map(
            fn($r) => ['activityType' => $r['activityType'], 'count' => (int) $r['count']],
            query("SELECT a.activity_type activityType, COUNT(*) count FROM user_activities a JOIN leads l ON l.id=a.lead_id WHERE $aWhere GROUP BY a.activity_type ORDER BY count DESC", $aArgs)->fetchAll()
        );
        foreach ($actByType as $row) $actTotal += $row['count'];
    }
    $legacyReports = (int) query(
        "SELECT COUNT(*) FROM followup_logs f JOIN leads l ON l.id=f.lead_id WHERE $leadBase AND f.created_at>=? AND f.created_at<?",
        [...$args, $start, $stop]
    )->fetchColumn();

    $submittedDailyReports = 0;
    if (caseTableReady('daily_reports')) {
        $drWhere = 'r.report_date>=? AND r.report_date<=?';
        $drArgs = [$from->format('Y-m-d'), $to->format('Y-m-d')];
        if ($personalOnly || $targetUser !== 'all') {
            $drWhere .= ' AND r.user_id=?';
            $drArgs[] = $targetUser;
        } elseif (($actor['dataScope'] ?? 'self') !== 'all') {
            $drWhere .= ' AND '.userIdsSqlCondition('r.user_id', $actor['scopeUserIds'] ?? [$actor['id']]);
        }
        if ($teamId !== 'all') {
            $drWhere .= ' AND r.team_id=?';
            $drArgs[] = $teamId;
        }
        $submittedDailyReports = (int) query("SELECT COUNT(*) FROM daily_reports r WHERE $drWhere", $drArgs)->fetchColumn();
    }

    // Structured follow-ups breakdown: scheduled, done, cancelled, overdue.
    $fupSummary = ['scheduled' => 0, 'done' => 0, 'cancelled' => 0, 'overdue' => 0, 'total' => 0];
    if (caseTableReady('followups')) {
        $fRow = query(
            "SELECT
             COUNT(*) total,
             COALESCE(SUM(f.status='scheduled' AND f.due_date>=?),0) scheduled,
             COALESCE(SUM(f.status='scheduled' AND f.due_date<?),0) overdue,
             COALESCE(SUM(f.status='done'),0) done,
             COALESCE(SUM(f.status='cancelled'),0) cancelled
             FROM followups f JOIN leads l ON l.id=f.lead_id
             WHERE $leadBase AND f.created_at>=? AND f.created_at<?",
            [...$args, $todayJalali, $todayJalali, $start, $stop]
        )->fetch();
        if ($fRow) $fupSummary = array_map('intval', $fRow);
    }

    $avgFirst = computeAvgFirstFollowup($leadBase, $args, $start, $stop);

    // Per-team breakdown (within actor scope).
    $teamBreakdown = [];
    if (!$personalOnly && rbacReady()) {
        $tScope = ($actor['dataScope'] ?? 'self') === 'all' ? '1' : (!empty($actor['teamIds']) ? userIdsSqlCondition('t.id', $actor['teamIds']) : '0=1');
        foreach (query("SELECT t.id,t.name,t.unit_name unitName,u.name managerName FROM teams t LEFT JOIN users u ON u.id=t.manager_user_id WHERE $tScope ORDER BY t.name")->fetchAll() as $t) {
            if ($teamId !== 'all' && $t['id'] !== $teamId) continue;
            $tLeads = query(
                "SELECT COUNT(*) leads, COALESCE(SUM(l.status='active'),0) active, COALESCE(SUM(l.status='won'),0) converted, COALESCE(SUM(l.status='lost'),0) lost
                 FROM leads l JOIN users m ON m.id=l.assigned_to
                 WHERE m.team_id=? AND l.status!='archived' AND l.created_at>=? AND l.created_at<? AND ".scopeSqlFor('l'),
                [$t['id'], $start, $stop]
            )->fetch();
            $tActs = caseTableReady('user_activities')
                ? (int) query('SELECT COUNT(*) FROM user_activities WHERE team_id=? AND occurred_at>=? AND occurred_at<?', [$t['id'], $start, $stop])->fetchColumn()
                : 0;
            $tFups = caseTableReady('followups')
                ? query("SELECT COALESCE(SUM(status='done'),0) done, COALESCE(SUM(status='scheduled' AND due_date<?),0) overdue FROM followups WHERE team_id=? AND created_at>=? AND created_at<?", [$todayJalali, $t['id'], $start, $stop])->fetch()
                : ['done' => 0, 'overdue' => 0];
            $tCount = (int) ($tLeads['leads'] ?? 0);
            $tWon = (int) ($tLeads['converted'] ?? 0);
            $tLost = (int) ($tLeads['lost'] ?? 0);
            $teamBreakdown[] = [
                'teamId' => $t['id'],
                'name' => $t['name'],
                'unitName' => $t['unitName'],
                'managerName' => $t['managerName'],
                'leads' => $tCount,
                'active' => (int) ($tLeads['active'] ?? 0),
                'converted' => $tWon,
                'lost' => $tLost,
                'activities' => $tActs,
                'followupsDone' => (int) ($tFups['done'] ?? 0),
                'followupsOverdue' => (int) ($tFups['overdue'] ?? 0),
                'conversionRate' => $tCount > 0 ? round($tWon / $tCount, 4) : null,
                'closeRate' => ($tWon + $tLost) > 0 ? round($tWon / ($tWon + $tLost), 4) : null,
            ];
        }
    }

    // Per-person breakdown within scope.
    $uScope = ($actor['dataScope'] ?? 'self') === 'all' ? '1' : userIdsSqlCondition('u.id', $actor['scopeUserIds'] ?? [$actor['id']]);
    $uFilter = [];
    $uArgs = [];
    if ($personalOnly || $targetUser !== 'all') { $uFilter[] = 'u.id=?'; $uArgs[] = $targetUser; }
    if ($teamId !== 'all' && rbacReady()) { $uFilter[] = 'u.team_id=?'; $uArgs[] = $teamId; }
    if ($roleFilter !== 'all') { $uFilter[] = 'u.role=?'; $uArgs[] = $roleFilter; }
    $uWhere = implode(' AND ', array_merge([$uScope, "u.status='active'"], $uFilter));
    $teamSelect = rbacReady() ? ', u.team_id teamId, t.name teamName' : ', NULL teamId, NULL teamName';
    $teamJoin = rbacReady() ? 'LEFT JOIN teams t ON t.id=u.team_id' : '';
    $people = query("SELECT u.id,u.name,u.role $teamSelect FROM users u $teamJoin WHERE $uWhere ORDER BY u.name LIMIT 200", $uArgs)->fetchAll();
    $personBreakdown = [];
    foreach ($people as $p) {
        $pLeads = query(
            "SELECT COUNT(*) leads, COALESCE(SUM(l.status='active'),0) active, COALESCE(SUM(l.status='won'),0) converted, COALESCE(SUM(l.status='lost'),0) lost
             FROM leads l WHERE l.assigned_to=? AND l.status!='archived' AND l.created_at>=? AND l.created_at<? AND ".scopeSqlFor('l'),
            [$p['id'], $start, $stop]
        )->fetch();
        $pActs = caseTableReady('user_activities')
            ? (int) query('SELECT COUNT(*) FROM user_activities WHERE actor_id=? AND occurred_at>=? AND occurred_at<?', [$p['id'], $start, $stop])->fetchColumn()
            : 0;
        $pDaily = caseTableReady('daily_reports')
            ? (int) query('SELECT COUNT(*) FROM daily_reports WHERE user_id=? AND report_date>=? AND report_date<=?', [$p['id'], $from->format('Y-m-d'), $to->format('Y-m-d')])->fetchColumn()
            : 0;
        $pFups = caseTableReady('followups')
            ? query("SELECT COALESCE(SUM(status='scheduled' AND due_date>=?),0) scheduled, COALESCE(SUM(status='scheduled' AND due_date<?),0) overdue, COALESCE(SUM(status='done'),0) done, COALESCE(SUM(status='cancelled'),0) cancelled FROM followups WHERE owner_id=? AND created_at>=? AND created_at<?", [$todayJalali, $todayJalali, $p['id'], $start, $stop])->fetch()
            : ['scheduled' => 0, 'overdue' => 0, 'done' => 0, 'cancelled' => 0];
        $pCount = (int) ($pLeads['leads'] ?? 0);
        $pWon = (int) ($pLeads['converted'] ?? 0);
        $pLost = (int) ($pLeads['lost'] ?? 0);
        $personBreakdown[] = [
            'userId' => $p['id'],
            'name' => $p['name'],
            'role' => $p['role'],
            'teamId' => $p['teamId'],
            'teamName' => $p['teamName'],
            'leads' => $pCount,
            'active' => (int) ($pLeads['active'] ?? 0),
            'converted' => $pWon,
            'lost' => $pLost,
            'activitiesCount' => $pActs,
            'submittedDailyReports' => $pDaily,
            'followups' => array_map('intval', $pFups ?: []),
            'conversionRate' => $pCount > 0 ? round($pWon / $pCount, 4) : null,
            'closeRate' => ($pWon + $pLost) > 0 ? round($pWon / ($pWon + $pLost), 4) : null,
        ];
    }

    // Drill-down: authorized sample of underlying leads behind the numbers (max 25).
    $drilldown = query(
        "SELECT l.id,l.full_name fullName,l.tracking_code trackingCode,l.status,l.contact_stage contactStage,
         l.lead_source leadSource,u.name assigneeName,l.next_action_date nextActionDate,
         CONCAT(REPLACE(l.created_at,' ','T'),'Z') createdAt
         FROM leads l LEFT JOIN users u ON u.id=l.assigned_to
         WHERE $leadBase AND l.created_at>=? AND l.created_at<?
         ORDER BY l.created_at DESC LIMIT 25",
        [...$args, $start, $stop]
    )->fetchAll();

    return [
        'mode' => $personalOnly ? 'personal' : 'management',
        'actorScope' => $actor['dataScope'] ?? 'self',
        'range' => ['from' => $from->format('Y-m-d'), 'to' => $to->format('Y-m-d'), 'timezone' => REPORT_TZ, 'todayJalali' => $todayJalali],
        'filters' => ['userId' => $targetUser, 'teamId' => $teamId, 'role' => $roleFilter, 'status' => $status, 'activityType' => $activityType],
        'empty' => $leadsTotal === 0 && $actTotal === 0 && $legacyReports === 0 && $fupSummary['total'] === 0 && $submittedDailyReports === 0,
        'leads' => [
            'total' => $leadsTotal,
            'assigned' => (int) ($leadTotals['assigned'] ?? 0),
            'unassigned' => (int) ($leadTotals['unassigned'] ?? 0),
            'active' => (int) ($leadTotals['active'] ?? 0),
            'converted' => $won,
            'lost' => $lost,
            'conversionRate' => $leadsTotal > 0 ? round($won / $leadsTotal, 4) : null,
            'closeRate' => ($won + $lost) > 0 ? round($won / ($won + $lost), 4) : null,
        ],
        'activities' => [
            'computedTotal' => $actTotal,
            'legacyCallReports' => $legacyReports,
            'submittedDailyReports' => $submittedDailyReports,
            'byType' => $actByType,
        ],
        'followups' => $fupSummary,
        'avgFirstFollowup' => $avgFirst,
        'dataQuality' => [
            'unassignedLeads' => (int) ($leadTotals['unassigned'] ?? 0),
            'leadsWithoutFollowup' => $avgFirst['excludedCount'],
            'missingSourceLeads' => (int) ($leadTotals['missingSource'] ?? 0),
        ],
        'teams' => $teamBreakdown,
        'people' => $personBreakdown,
        'drilldownLeads' => $drilldown,
        'timeSemantics' => [
            'leads' => 'بر اساس زمان ایجاد پرونده (leads.created_at) در بازه تهران.',
            'activities' => 'بر اساس زمان انجام فعالیت (user_activities.occurred_at)؛ زمان ثبت (created_at) جداگانه نگهداری می‌شود.',
            'followups' => 'بر اساس زمان ایجاد پیگیری (followups.created_at)؛ وضعیت معوق بر اساس سررسید شمسی نسبت به امروز تهران محاسبه می‌شود.',
            'dailyReports' => 'بر اساس تاریخ گزارش ثبت‌شده توسط شخص (daily_reports.report_date).',
        ],
        'formulas' => [
            'conversionRate' => ['formula' => 'converted ÷ leads.total', 'unit' => 'ratio (0..1)', 'denominator' => $leadsTotal, 'whenZero' => 'null'],
            'closeRate' => ['formula' => 'converted ÷ (converted + lost)', 'unit' => 'ratio (0..1)', 'denominator' => $won + $lost, 'whenZero' => 'null'],
            'avgFirstFollowup' => ['formula' => $avgFirst['formula'], 'unit' => 'hour', 'denominator' => $avgFirst['sampleSize'], 'whenZero' => 'null + reason'],
        ],
    ];
}

function personalReportSummary(): array {
    return buildDetailedReport(true);
}

function managementReportSummary(): array {
    return buildDetailedReport(false);
}
