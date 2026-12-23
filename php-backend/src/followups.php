<?php
declare(strict_types=1);

// Structured Follow-up Workflow (migration 006).
// Statuses: scheduled, done, cancelled; "overdue" is computed dynamically when status='scheduled' AND due_date < today() (Asia/Tehran).
// Supports cartable buckets (mine, today, upcoming, overdue, team), completion with optional next follow-up,
// cancellation with reason, rescheduling, reassignment with reason, full history, and deduplication via dedupe_key.

const ALLOWED_FOLLOWUP_TYPES = ['call', 'message', 'meeting', 'quote', 'visit', 'other'];
const ALLOWED_FOLLOWUP_STATUSES = ['scheduled', 'done', 'cancelled'];
const ALLOWED_CONTACT_METHODS = ['phone', 'in_person'];

function followupMethodSchemaReady(): bool {
    static $ready = null;
    global $db;
    if ($ready !== null) return $ready;
    try {
        $followupColumns = $db->query('SHOW COLUMNS FROM followups')->fetchAll(PDO::FETCH_COLUMN, 0);
        $historyColumns = $db->query('SHOW COLUMNS FROM followup_history')->fetchAll(PDO::FETCH_COLUMN, 0);
        $ready = count(array_intersect(['contact_method', 'result_method'], $followupColumns)) === 2
            && count(array_intersect(['from_contact_method', 'to_contact_method', 'from_result_method', 'to_result_method'], $historyColumns)) === 4;
    } catch (Throwable) {
        $ready = false;
    }
    return $ready;
}

function followupContactMethod(mixed $value, bool $required = false): ?string {
    if ($value === null || $value === '') {
        check(!$required, 400, 'روش انجام پیگیری را انتخاب کنید.');
        return null;
    }
    check(is_string($value) && in_array($value, ALLOWED_CONTACT_METHODS, true), 400, 'روش پیگیری نامعتبر است.');
    return $value;
}

function followupDedupeHash(string $leadId, string $dueDate, string $type, string $title): string {
    $norm = mb_strtolower(trim(preg_replace('/\s+/u', ' ', $title) ?? ''));
    return hash('sha256', "$leadId|$dueDate|$type|$norm");
}

function followupsDispatch(string $method, string $path, array $body): ?array {
    if ($path === '/api/followups') {
        if ($method === 'GET') return listFollowups();
        if ($method === 'POST') return createFollowup($body);
        throw new ApiFailure('متد مجاز نیست.', 405);
    }
    if (preg_match('#^/api/followups/([^/]+)/history$#D', $path, $m)) {
        check($method === 'GET', 405);
        return followupHistory($m[1]);
    }
    if (preg_match('#^/api/followups/([^/]+)$#D', $path, $m)) {
        if ($method === 'PATCH') return updateFollowup($m[1], $body);
        throw new ApiFailure('متد مجاز نیست.', 405);
    }
    return null;
}

function decorateFollowup(array $row, string $todayJalali): array {
    $row['effectiveStatus'] = ($row['status'] === 'scheduled' && $row['dueDate'] < $todayJalali) ? 'overdue' : $row['status'];
    $row['isOverdue'] = $row['effectiveStatus'] === 'overdue';
    return $row;
}

function listFollowups(): array {
    global $actor;
    check(caseTableReady('followups'), 503, 'جدول پیگیری‌های ساختاری (مهاجرت ۰۰۶) هنوز ایجاد نشده است.');
    check(followupMethodSchemaReady(), 503, 'برای ثبت و نمایش روش پیگیری، مهاجرت ۰۰۸ را اجرا کنید.');
    $todayJalali = today();
    $where = [scopeSqlFor('l', 'assigned_to')];
    $args = [];

    $bucket = (string) ($_GET['bucket'] ?? 'all');
    check(in_array($bucket, ['all', 'mine', 'today', 'upcoming', 'overdue', 'team'], true), 400, 'نمای کارتابل نامعتبر است.');
    if ($bucket === 'mine') {
        $where[] = 'f.owner_id=?';
        $args[] = $actor['id'];
    } elseif ($bucket === 'today') {
        $where[] = "f.status='scheduled' AND f.due_date=?";
        $args[] = $todayJalali;
    } elseif ($bucket === 'upcoming') {
        $where[] = "f.status='scheduled' AND f.due_date>?";
        $args[] = $todayJalali;
    } elseif ($bucket === 'overdue') {
        $where[] = "f.status='scheduled' AND f.due_date<?";
        $args[] = $todayJalali;
    } elseif ($bucket === 'team') {
        if (($actor['dataScope'] ?? 'self') === 'self') {
            $where[] = 'f.owner_id=?';
            $args[] = $actor['id'];
        } elseif (($actor['dataScope'] ?? 'self') !== 'all') {
            $where[] = userIdsSqlCondition('f.owner_id', $actor['scopeUserIds'] ?? [$actor['id']]);
        }
    }

    if (!empty($_GET['status'])) {
        $st = (string) $_GET['status'];
        if ($st === 'overdue') {
            $where[] = "f.status='scheduled' AND f.due_date<?";
            $args[] = $todayJalali;
        } else {
            check(in_array($st, ALLOWED_FOLLOWUP_STATUSES, true), 400, 'وضعیت پیگیری نامعتبر است.');
            $where[] = 'f.status=?';
            $args[] = $st;
        }
    }
    if (!empty($_GET['ownerId'])) {
        $oid = (string) $_GET['ownerId'];
        check(validId($oid), 400, 'شناسه مسئول پیگیری نامعتبر است.');
        check(userInActorScope($oid), 403, 'دسترسی به پیگیری‌های این کاربر ندارید.');
        $where[] = 'f.owner_id=?';
        $args[] = $oid;
    }
    if (!empty($_GET['teamId'])) {
        $tid = (string) $_GET['teamId'];
        check(validId($tid), 400);
        if (($actor['dataScope'] ?? 'self') !== 'all') {
            check(in_array($tid, $actor['teamIds'] ?? [], true), 403, 'دسترسی به تیم انتخاب‌شده ندارید.');
        }
        $where[] = 'f.team_id=?';
        $args[] = $tid;
    }
    if (!empty($_GET['leadId'])) {
        $lid = (string) $_GET['leadId'];
        check(validId($lid), 400);
        lead($lid);
        $where[] = 'f.lead_id=?';
        $args[] = $lid;
    }
    if (!empty($_GET['priority'])) {
        $where[] = 'f.priority=?';
        $args[] = (string) $_GET['priority'];
    }
    if (!empty($_GET['type'])) {
        $t = (string) $_GET['type'];
        check(in_array($t, ALLOWED_FOLLOWUP_TYPES, true), 400);
        $where[] = 'f.followup_type=?';
        $args[] = $t;
    }
    if (!empty($_GET['method'])) {
        $method = (string) $_GET['method'];
        check(in_array($method, [...ALLOWED_CONTACT_METHODS, 'unknown'], true), 400, 'روش پیگیری نامعتبر است.');
        if ($method === 'unknown') $where[] = 'f.contact_method IS NULL';
        else { $where[] = 'f.contact_method=?'; $args[] = $method; }
    }
    if (isset($_GET['dueFrom']) && trim((string) $_GET['dueFrom']) !== '') {
        $dueFrom = validateJalaliOptional((string) $_GET['dueFrom']);
        check($dueFrom !== null, 400);
        $where[] = 'f.due_date>=?';
        $args[] = $dueFrom;
    } else $dueFrom = null;
    if (isset($_GET['dueTo']) && trim((string) $_GET['dueTo']) !== '') {
        $dueTo = validateJalaliOptional((string) $_GET['dueTo']);
        check($dueTo !== null, 400);
        check($dueFrom === null || $dueFrom <= $dueTo, 400, 'پایان بازه باید بعد از آغاز آن باشد.');
        $where[] = 'f.due_date<=?';
        $args[] = $dueTo;
    }
    if (isset($_GET['q']) && trim((string) $_GET['q']) !== '') {
        $search = trim((string) $_GET['q']);
        check(mb_strlen($search) >= 2 && mb_strlen($search) <= 120, 400, 'جست‌وجو باید بین ۲ تا ۱۲۰ نویسه باشد.');
        $where[] = "CONCAT_WS(' ', l.full_name, l.company_name, l.mobile_phone, l.tracking_code, f.title) LIKE ?";
        $args[] = '%'.$search.'%';
    }

    $cond = implode(' AND ', $where);
    $sorts = [
        'due' => "FIELD(f.status,'scheduled','done','cancelled'), f.due_date ASC, f.updated_at DESC, f.id ASC",
        'priority' => "FIELD(f.priority,'فوری','بالا','متوسط','پایین'), f.due_date ASC, f.id ASC",
        'newest' => 'f.created_at DESC, f.id DESC',
        'status' => "FIELD(f.status,'scheduled','done','cancelled'), f.due_date ASC, f.id ASC",
    ];
    $sort = $_GET['sort'] ?? 'due';
    check(is_string($sort) && isset($sorts[$sort]), 400, 'ترتیب نمایش نامعتبر است.');
    $total = (int) query("SELECT COUNT(*) FROM followups f JOIN leads l ON l.id=f.lead_id WHERE $cond", $args)->fetchColumn();
    [$pagination, $limit] = paging($total);
    $rows = query(
        "SELECT f.id,f.lead_id leadId,l.full_name leadName,l.company_name companyName,l.mobile_phone mobilePhone,l.tracking_code trackingCode,
         f.owner_id ownerId,ou.name ownerName,f.created_by createdBy,cu.name createdByName,f.team_id teamId,t.name teamName,
         f.title,f.description,f.followup_type followupType,f.contact_method contactMethod,f.priority,f.due_date dueDate,f.status,f.outcome,f.result_method resultMethod,f.cancel_reason cancelReason,f.next_action nextAction,
         IF(f.completed_at IS NULL, NULL, CONCAT(REPLACE(f.completed_at,' ','T'),'Z')) completedAt,
         IF(f.cancelled_at IS NULL, NULL, CONCAT(REPLACE(f.cancelled_at,' ','T'),'Z')) cancelledAt,
         CONCAT(REPLACE(f.created_at,' ','T'),'Z') createdAt,
         CONCAT(REPLACE(f.updated_at,' ','T'),'Z') updatedAt
         FROM followups f
         JOIN leads l ON l.id=f.lead_id
         LEFT JOIN users ou ON ou.id=f.owner_id
         LEFT JOIN users cu ON cu.id=f.created_by
         LEFT JOIN teams t ON t.id=f.team_id
         WHERE $cond
         ORDER BY {$sorts[$sort]} $limit",
        $args
    )->fetchAll();

    $rows = array_map(fn(array $r) => decorateFollowup($r, $todayJalali), $rows);

    $baseScope = scopeSqlFor('l', 'assigned_to');
    $counts = query(
        "SELECT
         COALESCE(SUM(f.status='scheduled' AND f.due_date=?),0) today,
         COALESCE(SUM(f.status='scheduled' AND f.due_date<?),0) overdue,
         COALESCE(SUM(f.status='scheduled' AND f.due_date>?),0) upcoming,
         COALESCE(SUM(f.status='done'),0) done,
         COALESCE(SUM(f.status='cancelled'),0) cancelled
         FROM followups f JOIN leads l ON l.id=f.lead_id WHERE $baseScope",
        [$todayJalali, $todayJalali, $todayJalali]
    )->fetch();

    return [
        'data' => $rows,
        'pagination' => $pagination,
        'todayJalali' => $todayJalali,
        'timezone' => REPORT_TZ,
        'counts' => array_map('intval', $counts ?: []),
    ];
}

function createFollowup(array $body): array {
    global $actor, $settings;
    check(caseTableReady('followups'), 503, 'جدول پیگیری‌های ساختاری (مهاجرت ۰۰۶) هنوز ایجاد نشده است.');
    check(followupMethodSchemaReady(), 503, 'برای ثبت و نمایش روش پیگیری، مهاجرت ۰۰۸ را اجرا کنید.');

    $leadId = (string) ($body['leadId'] ?? '');
    check(validId($leadId), 400, 'شناسه پرونده نامعتبر است.');
    $lead = lead($leadId); // record-level access control
    check($lead['status'] !== 'archived', 409, 'برای پرونده بایگانی‌شده نمی‌توان پیگیری ثبت کرد.');

    $title = trim((string) ($body['title'] ?? ''));
    check(mb_strlen($title) >= 2 && mb_strlen($title) <= 200, 400, 'عنوان پیگیری باید بین ۲ تا ۲۰۰ نویسه باشد.');
    $description = trim((string) ($body['description'] ?? '')) ?: null;
    $type = (string) ($body['followupType'] ?? 'call');
    check(in_array($type, ALLOWED_FOLLOWUP_TYPES, true), 400, 'نوع پیگیری نامعتبر است.');
    $contactMethod = followupContactMethod($body['contactMethod'] ?? null);
    $priority = (string) ($body['priority'] ?? 'متوسط');
    $allowedPriorities = $settings['config']['forms']['priorities'] ?? ['فوری', 'بالا', 'متوسط', 'پایین'];
    check(in_array($priority, $allowedPriorities, true), 400, 'اولویت پیگیری مجاز نیست.');
    $dueDate = validateJalaliOptional((string) ($body['dueDate'] ?? ''));
    check($dueDate !== null, 400, 'تاریخ سررسید شمسی الزامی است (مثال: 1405/02/15).');

    $ownerId = $body['ownerId'] ?? ($lead['assignedTo'] ?? $actor['id']);
    check(is_string($ownerId) && validId($ownerId), 400, 'مسئول پیگیری نامعتبر است.');
    check((bool) query("SELECT 1 FROM users WHERE id=? AND status='active'", [$ownerId])->fetchColumn(), 400, 'مسئول پیگیری باید کاربر فعال باشد.');
    check(canAssignTo($ownerId) || $ownerId === $lead['assignedTo'], 403, 'اجازه تخصیص پیگیری به این کاربر را ندارید.');

    $teamId = rbacReady() ? (query('SELECT team_id FROM users WHERE id=?', [$ownerId])->fetchColumn() ?: null) : null;
    $dedupe = isset($body['dedupeKey']) && is_string($body['dedupeKey']) && trim($body['dedupeKey']) !== ''
        ? substr(trim($body['dedupeKey']), 0, 120)
        : followupDedupeHash($leadId, $dueDate, $type, $title);

    $existing = query('SELECT id,status FROM followups WHERE dedupe_key=?', [$dedupe])->fetch();
    if ($existing) {
        if (!empty($body['skipOnDuplicate'])) {
            return ['message' => 'پیگیری مشابه قبلاً ثبت شده بود.', 'deduped' => true, 'data' => ['id' => $existing['id'], 'status' => $existing['status']]];
        }
        throw new ApiFailure('پیگیری مشابه برای این پرونده و تاریخ قبلاً ثبت شده است.', 409);
    }

    $id = uuid();
    query(
        'INSERT INTO followups(id,lead_id,owner_id,created_by,team_id,title,description,followup_type,contact_method,priority,due_date,status,dedupe_key) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
        [$id, $leadId, $ownerId, $actor['id'], $teamId, $title, $description, $type, $contactMethod, $priority, $dueDate, 'scheduled', $dedupe]
    );
    if (caseTableReady('followup_history')) {
        query('INSERT INTO followup_history(id,followup_id,actor_id,event_type,to_owner_id,to_status,to_due_date,to_contact_method,reason) VALUES(?,?,?,?,?,?,?,?,?)',
            [uuid(), $id, $actor['id'], 'create', $ownerId, 'scheduled', $dueDate, $contactMethod, 'ثبت پیگیری']);
    }
    if (!empty($body['syncLead']) || $lead['nextActionDate'] === null) {
        saveLead(['nextAction' => $title, 'nextActionDate' => $dueDate], $lead);
    }
    touchActivity($leadId);
    eventLog('followup.create', $leadId, "$dueDate:$title");
    return ['message' => 'پیگیری ثبت شد.', 'deduped' => false, 'data' => ['id' => $id, 'leadId' => $leadId, 'ownerId' => $ownerId, 'dueDate' => $dueDate, 'status' => 'scheduled', 'contactMethod' => $contactMethod]];
}

function updateFollowup(string $id, array $body): array {
    global $actor, $rights;
    check(caseTableReady('followups'), 503);
    check(followupMethodSchemaReady(), 503, 'برای ثبت و نمایش روش پیگیری، مهاجرت ۰۰۸ را اجرا کنید.');
    check(validId($id), 400);
    $existing = query('SELECT * FROM followups WHERE id=?', [$id])->fetch();
    check((bool) $existing, 404, 'پیگیری یافت نشد.');
    $lead = lead($existing['lead_id']); // enforces lead access control

    $status = array_key_exists('status', $body) ? (string) $body['status'] : (string) $existing['status'];
    check(in_array($status, ALLOWED_FOLLOWUP_STATUSES, true), 400, 'وضعیت پیگیری معتبر نیست.');
    $dueDate = array_key_exists('dueDate', $body) ? validateJalaliOptional((string) $body['dueDate']) : (string) $existing['due_date'];
    check($dueDate !== null, 400, 'تاریخ سررسید معتبر نیست.');
    $ownerId = array_key_exists('ownerId', $body) ? (string) $body['ownerId'] : (string) ($existing['owner_id'] ?? '');
    $contactMethod = array_key_exists('contactMethod', $body) ? followupContactMethod($body['contactMethod']) : ($existing['contact_method'] ?? null);
    $resultMethod = array_key_exists('resultMethod', $body) ? followupContactMethod($body['resultMethod']) : ($existing['result_method'] ?? null);
    $reason = trim((string) ($body['reason'] ?? '')) ?: null;

    $ownerChanged = $ownerId !== '' && $ownerId !== ($existing['owner_id'] ?? '');
    if ($ownerChanged) {
        check(validId($ownerId), 400, 'شناسه مسئول جدید نامعتبر است.');
        check(!empty($rights['assign']) || !empty($rights['manage']), 403, 'اجازه انتقال پیگیری به فرد دیگر را ندارید.');
        check(canAssignTo($ownerId), 403, 'مسئول جدید خارج از محدوده دسترسی شما است.');
        check((bool) query("SELECT 1 FROM users WHERE id=? AND status='active'", [$ownerId])->fetchColumn(), 400, 'مسئول جدید باید فعال باشد.');
        check($reason !== null && mb_strlen($reason) >= 3, 400, 'برای انتقال پیگیری ثبت دلیل الزامی است.');
    }

    $outcome = array_key_exists('outcome', $body) ? (trim((string) $body['outcome']) ?: null) : $existing['outcome'];
    $cancelReason = array_key_exists('cancelReason', $body) ? (trim((string) $body['cancelReason']) ?: null) : $existing['cancel_reason'];
    $nextAction = array_key_exists('nextAction', $body) ? (trim((string) $body['nextAction']) ?: null) : $existing['next_action'];
    $completedAt = $existing['completed_at'];
    $cancelledAt = $existing['cancelled_at'];

    if ($status === 'done' && $existing['status'] !== 'done') {
        check($outcome !== null && mb_strlen($outcome) >= 2, 400, 'برای ثبت انجام پیگیری، نتیجه باید وارد شود.');
        $resultMethod = followupContactMethod($body['resultMethod'] ?? null, true);
        $completedAt = isset($body['completedAt']) ? parseUtcMoment((string) $body['completedAt']) : gmdate('Y-m-d H:i:s');
    }
    if ($status === 'cancelled' && $existing['status'] !== 'cancelled') {
        $cancelReason = $cancelReason ?: $reason;
        check($cancelReason !== null && mb_strlen($cancelReason) >= 3, 400, 'برای لغو پیگیری، ثبت علت الزامی است.');
        $cancelledAt = gmdate('Y-m-d H:i:s');
    }

    $teamId = $existing['team_id'];
    if ($ownerChanged && rbacReady()) {
        $teamId = query('SELECT team_id FROM users WHERE id=?', [$ownerId])->fetchColumn() ?: null;
    }

    query(
        'UPDATE followups SET owner_id=?,team_id=?,due_date=?,status=?,outcome=?,result_method=?,contact_method=?,completed_at=?,cancelled_at=?,cancel_reason=?,next_action=?,updated_at=NOW(3) WHERE id=?',
        [$ownerId ?: $existing['owner_id'], $teamId, $dueDate, $status, $outcome, $resultMethod, $contactMethod, $completedAt, $cancelledAt, $cancelReason, $nextAction, $id]
    );

    if (caseTableReady('followup_history')) {
        $methodChanged = $contactMethod !== ($existing['contact_method'] ?? null) || $resultMethod !== ($existing['result_method'] ?? null);
        $event = $ownerChanged ? 'reassign' : ($status !== $existing['status'] ? "status.$status" : ($dueDate !== $existing['due_date'] ? 'reschedule' : ($methodChanged ? 'method.update' : 'edit')));
        query(
            'INSERT INTO followup_history(id,followup_id,actor_id,event_type,from_owner_id,to_owner_id,from_status,to_status,from_due_date,to_due_date,from_contact_method,to_contact_method,from_result_method,to_result_method,reason) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
            [uuid(), $id, $actor['id'], $event, $existing['owner_id'], $ownerId ?: $existing['owner_id'], $existing['status'], $status, $existing['due_date'], $dueDate, $existing['contact_method'] ?? null, $contactMethod, $existing['result_method'] ?? null, $resultMethod, $reason ?: $cancelReason ?: $outcome]
        );
    }

    // Optional chaining: create next follow-up when completing the current one.
    $nextFollowupId = null;
    if ($status === 'done' && !empty($body['nextDueDate'])) {
        $nextTitle = $nextAction ?: ('ادامه: '.$existing['title']);
        $created = createFollowup([
            'leadId' => $existing['lead_id'],
            'ownerId' => $ownerId ?: ($existing['owner_id'] ?: $actor['id']),
            'title' => $nextTitle,
            'followupType' => $existing['followup_type'],
            'contactMethod' => $body['nextContactMethod'] ?? $contactMethod,
            'priority' => $existing['priority'],
            'dueDate' => (string) $body['nextDueDate'],
            'syncLead' => true,
            'skipOnDuplicate' => true,
        ]);
        $nextFollowupId = $created['data']['id'] ?? null;
    } elseif ($dueDate !== $existing['due_date'] && $status === 'scheduled') {
        saveLead(['nextActionDate' => $dueDate], $lead);
    }

    touchActivity($existing['lead_id']);
    eventLog('followup.update', $existing['lead_id'], "$status:$id");
    return ['message' => 'پیگیری به‌روزرسانی شد.', 'data' => ['id' => $id, 'status' => $status, 'dueDate' => $dueDate, 'contactMethod' => $contactMethod, 'resultMethod' => $resultMethod, 'nextFollowupId' => $nextFollowupId]];
}

function followupHistory(string $id): array {
    check(caseTableReady('followups') && caseTableReady('followup_history'), 503);
    check(followupMethodSchemaReady(), 503, 'برای نمایش تاریخچه روش پیگیری، مهاجرت ۰۰۸ را اجرا کنید.');
    check(validId($id), 400);
    $fup = query('SELECT lead_id FROM followups WHERE id=?', [$id])->fetch();
    check((bool) $fup, 404, 'پیگیری یافت نشد.');
    lead($fup['lead_id']); // enforces lead access control
    $rows = query(
        "SELECT h.id,h.event_type eventType,au.name actorName,fu.name fromOwnerName,tu.name toOwnerName,
         h.from_status fromStatus,h.to_status toStatus,h.from_due_date fromDueDate,h.to_due_date toDueDate,
         h.from_contact_method fromContactMethod,h.to_contact_method toContactMethod,h.from_result_method fromResultMethod,h.to_result_method toResultMethod,
         h.reason,CONCAT(REPLACE(h.created_at,' ','T'),'Z') createdAt
         FROM followup_history h
         LEFT JOIN users au ON au.id=h.actor_id
         LEFT JOIN users fu ON fu.id=h.from_owner_id
         LEFT JOIN users tu ON tu.id=h.to_owner_id
         WHERE h.followup_id=? ORDER BY h.created_at DESC, h.id DESC",
        [$id]
    )->fetchAll();
    return ['data' => $rows];
}
