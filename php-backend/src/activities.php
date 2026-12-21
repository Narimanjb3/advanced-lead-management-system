<?php
declare(strict_types=1);

// Individual Activities & Personal Daily/Periodic Reports (migration 006).
// Activities connect to lead_id, actor_id (ثبت‌کننده), assignee_id (مسئول), team_id,
// occurred_at (زمان انجام) and created_at (زمان ثبت).
// Daily reports explicitly separate "submittedReports" (گزارش ثبت‌شده توسط شخص) from
// "computedActivityStats" (آمار محاسبه‌شده از فعالیت‌ها).

const ALLOWED_ACTIVITY_TYPES = ['call', 'message', 'meeting', 'note', 'followup', 'negotiation', 'other'];
const ALLOWED_ACTIVITY_STATUSES = ['done', 'planned', 'cancelled'];

function validateJalaliOptional(?string $value): ?string {
    if ($value === null) return null;
    $date = latin(trim($value));
    if ($date === '') return null;
    check((bool) preg_match('~^(\d{4})/(\d{2})/(\d{2})$~D', $date, $parts), 400, 'قالب تاریخ شمسی باید YYYY/MM/DD باشد.');
    [, $year, $month, $day] = array_map('intval', $parts);
    check(
        $year >= 1300 && $year <= 1599 && $month >= 1 && $month <= 12
        && $day >= 1 && $day <= ($month <= 6 ? 31 : ($month < 12 ? 30 : (int) ((startDay($year + 1) - startDay($year)) / 86400) - 336)),
        400,
        'تاریخ شمسی معتبر نیست.'
    );
    return $date;
}

function parseUtcMoment(?string $value): string {
    if ($value === null || trim($value) === '') {
        return gmdate('Y-m-d H:i:s');
    }
    $raw = trim($value);
    try {
        $dt = new DateTimeImmutable($raw);
        return $dt->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d H:i:s');
    } catch (Throwable) {
        throw new ApiFailure('زمان انجام فعالیت معتبر نیست.', 400);
    }
}

function activitiesDispatch(string $method, string $path, array $body): ?array {
    if ($path === '/api/activities') {
        if ($method === 'GET') return listActivities();
        if ($method === 'POST') return createActivity($body);
        throw new ApiFailure('متد مجاز نیست.', 405);
    }
    if (preg_match('#^/api/activities/([^/]+)$#D', $path, $m)) {
        if ($method === 'PATCH') return editActivity($m[1], $body);
        throw new ApiFailure('متد مجاز نیست.', 405);
    }
    if ($path === '/api/daily-reports') {
        if ($method === 'GET') return listDailyReports();
        if ($method === 'POST') return upsertDailyReport($body);
        throw new ApiFailure('متد مجاز نیست.', 405);
    }
    return null;
}

function listActivities(): array {
    global $actor;
    check(caseTableReady('user_activities'), 503, 'جدول فعالیت‌های فردی (مهاجرت ۰۰۶) هنوز ایجاد نشده است.');
    $where = [scopeSqlFor('l', 'assigned_to')];
    $args = [];

    if (!empty($_GET['leadId'])) {
        $leadId = (string) $_GET['leadId'];
        check(validId($leadId), 400, 'شناسه پرونده نامعتبر است.');
        lead($leadId); // enforces server-side record scope
        $where[] = 'a.lead_id=?';
        $args[] = $leadId;
    }
    if (!empty($_GET['userId'])) {
        $uid = (string) $_GET['userId'];
        check(validId($uid), 400, 'شناسه کاربر نامعتبر است.');
        check(userInActorScope($uid), 403, 'دسترسی به فعالیت‌های این کاربر ندارید.');
        $where[] = '(a.actor_id=? OR a.assignee_id=?)';
        array_push($args, $uid, $uid);
    }
    if (!empty($_GET['teamId'])) {
        $tid = (string) $_GET['teamId'];
        check(validId($tid), 400, 'شناسه تیم نامعتبر است.');
        if (($actor['dataScope'] ?? 'self') !== 'all') {
            check(in_array($tid, $actor['teamIds'] ?? [], true), 403, 'دسترسی به این تیم ندارید.');
        }
        $where[] = 'a.team_id=?';
        $args[] = $tid;
    }
    if (!empty($_GET['type'])) {
        $type = (string) $_GET['type'];
        check(in_array($type, ALLOWED_ACTIVITY_TYPES, true), 400, 'نوع فعالیت نامعتبر است.');
        $where[] = 'a.activity_type=?';
        $args[] = $type;
    }
    if (!empty($_GET['from'])) {
        $from = reportDay((string) $_GET['from']);
        $where[] = 'a.occurred_at>=?';
        $args[] = reportUtc($from);
    }
    if (!empty($_GET['to'])) {
        $to = reportDay((string) $_GET['to']);
        $where[] = 'a.occurred_at<?';
        $args[] = reportUtc($to->modify('+1 day'));
    }

    $cond = implode(' AND ', $where);
    $total = (int) query("SELECT COUNT(*) FROM user_activities a JOIN leads l ON l.id=a.lead_id WHERE $cond", $args)->fetchColumn();
    [$pagination, $limit] = paging($total);
    $rows = query(
        "SELECT a.id,a.lead_id leadId,l.full_name leadName,l.tracking_code trackingCode,
         a.actor_id actorId,au.name actorName,a.assignee_id assigneeId,su.name assigneeName,
         a.team_id teamId,t.name teamName,a.activity_type activityType,a.outcome,a.status,
         a.title,a.notes,a.next_followup_date nextFollowupDate,
         CONCAT(REPLACE(a.occurred_at,' ','T'),'Z') occurredAt,
         CONCAT(REPLACE(a.created_at,' ','T'),'Z') createdAt,
         IF(a.edited_at IS NULL, NULL, CONCAT(REPLACE(a.edited_at,' ','T'),'Z')) editedAt,
         a.edit_history_json editHistoryJson
         FROM user_activities a
         JOIN leads l ON l.id=a.lead_id
         LEFT JOIN users au ON au.id=a.actor_id
         LEFT JOIN users su ON su.id=a.assignee_id
         LEFT JOIN teams t ON t.id=a.team_id
         WHERE $cond ORDER BY a.occurred_at DESC, a.id DESC $limit",
        $args
    )->fetchAll();

    foreach ($rows as &$row) {
        $row['editHistory'] = $row['editHistoryJson'] ? json_decode((string) $row['editHistoryJson'], true) : [];
        unset($row['editHistoryJson']);
    }
    return compact('rows', 'pagination') + ['data' => $rows];
}

function createActivity(array $body): array {
    global $actor, $rights;
    check(caseTableReady('user_activities'), 503, 'جدول فعالیت‌های فردی (مهاجرت ۰۰۶) هنوز ایجاد نشده است.');
    check(!empty($rights['activities']) || !empty($rights['edit']), 403);

    $leadId = (string) ($body['leadId'] ?? '');
    check(validId($leadId), 400, 'شناسه پرونده معتبر نیست.');
    $lead = lead($leadId); // enforces record-level scope
    check($lead['status'] !== 'archived', 409, 'امکان ثبت فعالیت روی پرونده بایگانی‌شده وجود ندارد.');

    $type = (string) ($body['activityType'] ?? '');
    check(in_array($type, ALLOWED_ACTIVITY_TYPES, true), 400, 'نوع فعالیت معتبر نیست.');
    $status = (string) ($body['status'] ?? 'done');
    check(in_array($status, ALLOWED_ACTIVITY_STATUSES, true), 400, 'وضعیت فعالیت معتبر نیست.');

    $title = trim((string) ($body['title'] ?? ''));
    check(mb_strlen($title) >= 2 && mb_strlen($title) <= 200, 400, 'عنوان فعالیت باید بین ۲ تا ۲۰۰ نویسه باشد.');
    $outcome = trim((string) ($body['outcome'] ?? ''));
    $outcome = $outcome === '' ? null : mb_substr($outcome, 0, 160);
    $notes = trim((string) ($body['notes'] ?? ''));
    check(mb_strlen($notes) <= 8000, 400, 'توضیحات فعالیت بیش از حد طولانی است.');
    $notes = $notes === '' ? null : $notes;
    $nextDate = validateJalaliOptional(isset($body['nextFollowupDate']) ? (string) $body['nextFollowupDate'] : null);
    $occurredAt = parseUtcMoment(isset($body['occurredAt']) ? (string) $body['occurredAt'] : null);

    $assigneeId = $body['assigneeId'] ?? ($lead['assignedTo'] ?? $actor['id']);
    if ($assigneeId !== null && $assigneeId !== '') {
        check(is_string($assigneeId) && validId($assigneeId), 400, 'مسئول فعالیت نامعتبر است.');
        check(canAssignTo($assigneeId) || $assigneeId === $lead['assignedTo'], 403, 'اجازه ثبت فعالیت برای این مسئول را ندارید.');
    } else {
        $assigneeId = $actor['id'];
    }
    $teamId = null;
    if (rbacReady()) {
        $teamId = query('SELECT team_id FROM users WHERE id=?', [$assigneeId])->fetchColumn() ?: ($actor['teamId'] ?? null);
    }

    $id = uuid();
    query(
        'INSERT INTO user_activities(id,lead_id,actor_id,assignee_id,team_id,activity_type,outcome,status,title,notes,occurred_at,next_followup_date) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
        [$id, $leadId, $actor['id'], $assigneeId, $teamId, $type, $outcome, $status, $title, $notes, $occurredAt, $nextDate]
    );
    touchActivity($leadId);
    if ($nextDate && !empty($body['syncLeadNextDate'])) {
        saveLead(['nextActionDate' => $nextDate, 'nextAction' => $title], $lead);
    }
    eventLog('activity.create', $leadId, "$type:$title");
    return ['message' => 'فعالیت ثبت شد.', 'data' => ['id' => $id, 'leadId' => $leadId, 'activityType' => $type, 'occurredAt' => str_replace(' ', 'T', $occurredAt).'Z']];
}

function editActivity(string $id, array $body): array {
    global $actor, $rights;
    check(caseTableReady('user_activities'), 503);
    check(validId($id), 400);
    $existing = query('SELECT * FROM user_activities WHERE id=?', [$id])->fetch();
    check((bool) $existing, 404, 'فعالیت یافت نشد.');
    lead($existing['lead_id']); // enforce lead scope
    $isOwner = $existing['actor_id'] === $actor['id'];
    $isManager = !empty($rights['assign']) || !empty($rights['manage']);
    check($isOwner || $isManager, 403, 'اجازه ویرایش فعالیت این کاربر را ندارید.');

    $title = array_key_exists('title', $body) ? trim((string) $body['title']) : (string) $existing['title'];
    check(mb_strlen($title) >= 2 && mb_strlen($title) <= 200, 400, 'عنوان فعالیت باید بین ۲ تا ۲۰۰ نویسه باشد.');
    $type = array_key_exists('activityType', $body) ? (string) $body['activityType'] : (string) $existing['activity_type'];
    check(in_array($type, ALLOWED_ACTIVITY_TYPES, true), 400, 'نوع فعالیت نامعتبر است.');
    $status = array_key_exists('status', $body) ? (string) $body['status'] : (string) $existing['status'];
    check(in_array($status, ALLOWED_ACTIVITY_STATUSES, true), 400, 'وضعیت فعالیت نامعتبر است.');
    $outcome = array_key_exists('outcome', $body) ? (trim((string) $body['outcome']) ?: null) : $existing['outcome'];
    $notes = array_key_exists('notes', $body) ? (trim((string) $body['notes']) ?: null) : $existing['notes'];
    $nextDate = array_key_exists('nextFollowupDate', $body)
        ? validateJalaliOptional($body['nextFollowupDate'] === null ? null : (string) $body['nextFollowupDate'])
        : $existing['next_followup_date'];

    $history = $existing['edit_history_json'] ? json_decode((string) $existing['edit_history_json'], true) : [];
    if (!is_array($history)) $history = [];
    $history[] = [
        'editedAt' => gmdate('Y-m-d\TH:i:s\Z'),
        'editorId' => $actor['id'],
        'editorName' => $actor['name'],
        'reason' => trim((string) ($body['reason'] ?? '')) ?: null,
        'previous' => [
            'title' => $existing['title'],
            'activityType' => $existing['activity_type'],
            'outcome' => $existing['outcome'],
            'status' => $existing['status'],
            'notes' => $existing['notes'],
            'nextFollowupDate' => $existing['next_followup_date'],
        ],
    ];
    $history = array_slice($history, -25);

    query(
        'UPDATE user_activities SET activity_type=?,outcome=?,status=?,title=?,notes=?,next_followup_date=?,edited_at=NOW(3),edit_history_json=?,updated_at=NOW(3) WHERE id=?',
        [$type, $outcome, $status, $title, $notes, $nextDate, json_encode($history, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR), $id]
    );
    touchActivity($existing['lead_id']);
    eventLog('activity.edit', $existing['lead_id'], $id);
    return ['message' => 'تغییرات فعالیت ذخیره شد.', 'data' => ['id' => $id, 'editCount' => count($history)]];
}

function listDailyReports(): array {
    global $actor;
    check(caseTableReady('daily_reports'), 503, 'جدول گزارش روزانه (مهاجرت ۰۰۶) هنوز ایجاد نشده است.');
    $tz = new DateTimeZone(REPORT_TZ);
    $today = new DateTimeImmutable('today', $tz);
    $from = reportDay((string) ($_GET['from'] ?? $today->modify('-6 days')->format('Y-m-d')));
    $to = reportDay((string) ($_GET['to'] ?? $today->format('Y-m-d')));
    check($from <= $to, 400, 'تاریخ شروع نباید بعد از تاریخ پایان باشد.');
    check((int) $from->diff($to)->format('%a') < 93, 400, 'بازه گزارش فردی حداکثر ۹۳ روز است.');

    $targetUser = (string) ($_GET['userId'] ?? '');
    if ($targetUser !== '') {
        check(validId($targetUser), 400, 'شناسه کاربر نامعتبر است.');
        check(userInActorScope($targetUser), 403, 'اجازه مشاهده گزارش این کاربر را ندارید.');
        $userCond = 'r.user_id=?';
        $actUserCond = 'a.actor_id=?';
        $userArgs = [$targetUser];
    } elseif (($actor['dataScope'] ?? 'self') === 'all') {
        $userCond = '1';
        $actUserCond = '1';
        $userArgs = [];
    } else {
        $ids = $actor['scopeUserIds'] ?? [$actor['id']];
        $userCond = userIdsSqlCondition('r.user_id', $ids);
        $actUserCond = userIdsSqlCondition('a.actor_id', $ids);
        $userArgs = [];
    }

    $fromStr = $from->format('Y-m-d');
    $toStr = $to->format('Y-m-d');
    $submitted = query(
        "SELECT r.id,r.user_id userId,u.name userName,u.role userRole,r.team_id teamId,t.name teamName,
         r.report_date reportDate,r.summary,r.highlights,r.blockers,
         CONCAT(REPLACE(r.created_at,' ','T'),'Z') createdAt,
         CONCAT(REPLACE(r.updated_at,' ','T'),'Z') updatedAt
         FROM daily_reports r
         JOIN users u ON u.id=r.user_id
         LEFT JOIN teams t ON t.id=r.team_id
         WHERE $userCond AND r.report_date>=? AND r.report_date<=?
         ORDER BY r.report_date DESC, u.name",
        [...$userArgs, $fromStr, $toStr]
    )->fetchAll();

    // Computed activity stats strictly separated from user-written reports.
    $startUtc = reportUtc($from);
    $stopUtc = reportUtc($to->modify('+1 day'));
    $byType = [];
    $byOutcome = [];
    $totalActivities = 0;
    if (caseTableReady('user_activities')) {
        $byType = array_map(
            fn($r) => ['activityType' => $r['activityType'], 'count' => (int) $r['count']],
            query(
                "SELECT a.activity_type activityType, COUNT(*) count
                 FROM user_activities a JOIN leads l ON l.id=a.lead_id
                 WHERE $actUserCond AND ".scopeSqlFor('l', 'assigned_to')." AND a.occurred_at>=? AND a.occurred_at<?
                 GROUP BY a.activity_type ORDER BY count DESC",
                [...$userArgs, $startUtc, $stopUtc]
            )->fetchAll()
        );
        $byOutcome = array_map(
            fn($r) => ['outcome' => $r['outcome'], 'count' => (int) $r['count']],
            query(
                "SELECT COALESCE(NULLIF(TRIM(a.outcome),''),'ثبت نشده') outcome, COUNT(*) count
                 FROM user_activities a JOIN leads l ON l.id=a.lead_id
                 WHERE $actUserCond AND ".scopeSqlFor('l', 'assigned_to')." AND a.occurred_at>=? AND a.occurred_at<?
                 GROUP BY outcome ORDER BY count DESC LIMIT 20",
                [...$userArgs, $startUtc, $stopUtc]
            )->fetchAll()
        );
        foreach ($byType as $row) $totalActivities += $row['count'];
    }

    $legacyFollowups = (int) query(
        "SELECT COUNT(*) FROM followup_logs f JOIN leads l ON l.id=f.lead_id
         WHERE ".str_replace('a.actor_id', 'f.user_id', $actUserCond)." AND ".scopeSqlFor('l', 'assigned_to')." AND f.created_at>=? AND f.created_at<?",
        [...$userArgs, $startUtc, $stopUtc]
    )->fetchColumn();

    return [
        'range' => ['from' => $fromStr, 'to' => $toStr, 'timezone' => REPORT_TZ],
        'submittedReports' => $submitted,
        'computedActivityStats' => [
            'totalActivities' => $totalActivities,
            'legacyCallReports' => $legacyFollowups,
            'byType' => $byType,
            'byOutcome' => $byOutcome,
        ],
        'distinctionNote' => '«submittedReports» متن گزارش ثبت‌شده توسط خود فرد است؛ «computedActivityStats» آمار محاسبه‌شده خودکار از فعالیت‌های واقعی ثبت‌شده در بازه است.',
    ];
}

function upsertDailyReport(array $body): array {
    global $actor;
    check(caseTableReady('daily_reports'), 503, 'جدول گزارش روزانه (مهاجرت ۰۰۶) هنوز ایجاد نشده است.');
    $tz = new DateTimeZone(REPORT_TZ);
    $rawDate = (string) ($body['reportDate'] ?? (new DateTimeImmutable('today', $tz))->format('Y-m-d'));
    $day = reportDay($rawDate)->format('Y-m-d');
    $summary = trim((string) ($body['summary'] ?? ''));
    check(mb_strlen($summary) >= 5 && mb_strlen($summary) <= 8000, 400, 'خلاصه گزارش روزانه باید حداقل ۵ نویسه باشد.');
    $highlights = trim((string) ($body['highlights'] ?? '')) ?: null;
    $blockers = trim((string) ($body['blockers'] ?? '')) ?: null;

    $existingId = query('SELECT id FROM daily_reports WHERE user_id=? AND report_date=?', [$actor['id'], $day])->fetchColumn();
    if ($existingId) {
        query('UPDATE daily_reports SET summary=?,highlights=?,blockers=?,updated_at=NOW(3) WHERE id=?', [$summary, $highlights, $blockers, $existingId]);
        eventLog('daily_report.edit', null, $day);
        return ['message' => 'گزارش روزانه به‌روزرسانی شد.', 'data' => ['id' => (string) $existingId, 'reportDate' => $day]];
    }
    $id = uuid();
    query(
        'INSERT INTO daily_reports(id,user_id,team_id,report_date,summary,highlights,blockers) VALUES(?,?,?,?,?,?,?)',
        [$id, $actor['id'], $actor['teamId'] ?? null, $day, $summary, $highlights, $blockers]
    );
    eventLog('daily_report.create', null, $day);
    return ['message' => 'گزارش روزانه ثبت شد.', 'data' => ['id' => $id, 'reportDate' => $day]];
}
