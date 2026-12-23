<?php
declare(strict_types=1);

// Case-management extras for migration 005:
// tags/custom fields, timeline history, attachments, saved views and controlled bulk operations.
// Every read stays behind lead()/scopeSql(); every write is server-authorised and audit-logged.

function caseExtrasReady(): bool {
    static $ready = null;
    global $db;
    if ($ready === null) {
        try {
            $ready = (bool) $db->query("SHOW COLUMNS FROM leads LIKE 'tags'")->fetch();
        } catch (Throwable) {
            $ready = false;
        }
    }
    return $ready;
}

function caseTableReady(string $table): bool {
    static $cache = [];
    global $db;
    if (!array_key_exists($table, $cache)) {
        try {
            $cache[$table] = (bool) $db->query("SHOW TABLES LIKE ".$db->quote($table))->fetch();
        } catch (Throwable) {
            $cache[$table] = false;
        }
    }
    return $cache[$table];
}

function decorateCase(array $row): array {
    global $db;
    $row['tags'] = [];
    $row['customFields'] = null;
    $row['lastActivityAt'] = $row['updatedAt'] ?? null;
    if (!caseExtrasReady() || empty($row['id'])) return $row;
    try {
        $extra = query('SELECT tags, custom_fields, last_activity_at FROM leads WHERE id=?', [$row['id']])->fetch();
        if ($extra) {
            $row['tags'] = $extra['tags'] === null || $extra['tags'] === '' ? [] : array_values(array_filter(explode(',', $extra['tags'])));
            $row['customFields'] = $extra['custom_fields'] ? json_decode((string) $extra['custom_fields'], true, 32, JSON_THROW_ON_ERROR) : null;
            $row['lastActivityAt'] = $extra['last_activity_at'] ? str_replace(' ', 'T', $extra['last_activity_at']).'Z' : ($row['updatedAt'] ?? null);
        }
    } catch (Throwable) {
        // Decorative extras must never break the existing lead API.
    }
    return $row;
}

function normalizeTags($value): string {
    $tags = is_array($value) ? $value : [$value];
    $clean = [];
    foreach ($tags as $tag) {
        if (!is_string($tag)) continue;
        $tag = trim(preg_replace('/\s+/u', ' ', $tag) ?? '');
        if ($tag === '' || mb_strlen($tag) > 30) continue;
        $clean[mb_strtolower($tag)] = $tag;
        if (count($clean) >= 20) break;
    }
    return implode(',', array_values($clean));
}

function saveCaseExtras(string $id, array $input): void {
    if (!caseExtrasReady()) return;
    $sets = [];
    $args = [];
    if (array_key_exists('tags', $input)) {
        check(is_array($input['tags']) || is_string($input['tags']), 400, 'برچسب‌ها باید فهرست یا متن باشند.');
        $sets[] = 'tags=?';
        $args[] = normalizeTags($input['tags']);
    }
    if (array_key_exists('customFields', $input)) {
        $fields = $input['customFields'];
        check(is_array($fields), 400, 'فیلدهای سفارشی باید شیء باشند.');
        check(count($fields) <= 30, 400, 'حداکثر ۳۰ فیلد سفارشی مجاز است.');
        $clean = [];
        foreach ($fields as $key => $value) {
            check(is_string($key) && mb_strlen($key) <= 80, 400, 'نام فیلد سفارشی نامعتبر است.');
            check($value === null || is_scalar($value), 400, 'مقدار فیلد سفارشی نامعتبر است.');
            $clean[mb_substr($key, 0, 80)] = mb_substr(trim((string) $value), 0, 1000);
        }
        $sets[] = 'custom_fields=?';
        $args[] = json_encode($clean, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
    }
    if (!$sets) return;
    $sets[] = 'last_activity_at=NOW(3)';
    $args[] = $id;
    query('UPDATE leads SET '.implode(',', $sets).' WHERE id=?', $args);
}

function touchActivity(string $id): void {
    if (caseExtrasReady()) query('UPDATE leads SET last_activity_at=NOW(3) WHERE id=?', [$id]);
}

function recordLeadHistory(array $old, array $new, ?string $actorId): void {
    global $db;
    if (!caseTableReady('lead_stage_events') || !caseTableReady('lead_assignment_history')) return;
    $id = $new['id'] ?? $old['id'] ?? null;
    if (!$id) return;
    try {
        if (($old['contactStage'] ?? null) !== ($new['contactStage'] ?? null) || ($old['status'] ?? null) !== ($new['status'] ?? null)) {
            query('INSERT INTO lead_stage_events(id,lead_id,actor_id,from_stage,to_stage,from_status,to_status) VALUES(?,?,?,?,?,?,?)',
                [uuid(), $id, $actorId, $old['contactStage'] ?? null, $new['contactStage'] ?? null, $old['status'] ?? null, $new['status'] ?? null]);
        }
        if (($old['assignedTo'] ?? null) !== ($new['assignedTo'] ?? null)) {
            query('INSERT INTO lead_assignment_history(id,lead_id,actor_id,from_user_id,to_user_id,reason) VALUES(?,?,?,?,?,?)',
                [uuid(), $id, $actorId, $old['assignedTo'] ?? null, $new['assignedTo'] ?? null, 'تغییر از پرونده']);
        }
    } catch (Throwable) {
        // History is additive; never fail the main save because an audit insert failed.
    }
}

function caseDispatch(string $method, string $path, array $body): ?array {
    if ($path === '/api/views') {
        if ($method === 'GET') return listViews();
        if ($method === 'POST') return saveView(null, $body);
        return null;
    }
    if (preg_match('#^/api/views/([^/]+)$#D', $path, $m)) {
        if ($method === 'PATCH') return saveView($m[1], $body);
        if ($method === 'DELETE') return deleteView($m[1]);
        return null;
    }
    if ($path === '/api/leads/bulk' && $method === 'POST') return bulkLeads($body);
    if (preg_match('#^/api/leads/([^/]+)/(history|attachments)(/.*)?$#D', $path, $m)) {
        return leadSubresource($m[1], $m[2], $m[3] ?? '', $method, $body);
    }
    if (preg_match('#^/api/attachments/([^/]+)/download$#D', $path, $m) && $method === 'GET') {
        return downloadAttachment($m[1]);
    }
    return null;
}

function listViews(): array {
    global $actor;
    $rows = query("SELECT id,name,scope,entity,query_json queryJson,is_default isDefault,created_at createdAt,updated_at updatedAt FROM saved_views WHERE owner_id=? OR scope='shared' ORDER BY is_default DESC, updated_at DESC LIMIT 200", [$actor['id']])->fetchAll();
    foreach ($rows as &$row) {
        $row['isDefault'] = (bool) $row['isDefault'];
        $row['query'] = json_decode((string) $row['queryJson'], true, 32, JSON_THROW_ON_ERROR);
        unset($row['queryJson']);
    }
    return ['data' => $rows];
}

function saveView(?string $id, array $body): array {
    global $actor, $rights;
    check(caseTableReady('saved_views'), 503, 'جدول نماهای ذخیره‌شده هنوز مهاجرت نشده است.');
    $name = trim((string) ($body['name'] ?? ''));
    check(mb_strlen($name) >= 2 && mb_strlen($name) <= 80, 400, 'نام نما باید بین ۲ تا ۸۰ نویسه باشد.');
    $scope = ($body['scope'] ?? 'personal') === 'shared' ? 'shared' : 'personal';
    if ($scope === 'shared') check($rights['manage'] || $rights['assign'], 403, 'فقط مدیران می‌توانند نمای مشترک بسازند.');
    $query = $body['query'] ?? [];
    if (is_string($query)) {
        parse_str(ltrim($query, '?'), $parsed);
        $query = $parsed;
    }
    check(is_array($query), 400, 'تعریف فیلتر نما نامعتبر است.');
    check(strlen(json_encode($query, JSON_UNESCAPED_UNICODE) ?: '') <= 4000, 400, 'حجم فیلتر نما زیاد است.');
    $isDefault = !empty($body['isDefault']);
    if ($id) {
        check(validId($id), 400);
        $existing = query('SELECT * FROM saved_views WHERE id=?', [$id])->fetch();
        check((bool) $existing, 404, 'نما یافت نشد.');
        check($existing['owner_id'] === $actor['id'] || $rights['manage'], 403);
        query('UPDATE saved_views SET name=?,scope=?,query_json=?,is_default=?,updated_at=NOW(3) WHERE id=?',
            [$name, $scope, json_encode($query, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR), $isDefault ? 1 : 0, $id]);
        if ($isDefault) query('UPDATE saved_views SET is_default=0 WHERE owner_id=? AND id<>?', [$actor['id'], $id]);
        return eventLog('view.edit', null, $name);
    }
    $newId = uuid();
    query('INSERT INTO saved_views(id,owner_id,name,scope,entity,query_json,is_default) VALUES(?,?,?,?,?,?,?)',
        [$newId, $actor['id'], $name, $scope, 'lead', json_encode($query, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR), $isDefault ? 1 : 0]);
    if ($isDefault) query('UPDATE saved_views SET is_default=0 WHERE owner_id=? AND id<>?', [$actor['id'], $newId]);
    return eventLog('view.create', null, $name) + ['data' => ['id' => $newId]];
}

function deleteView(string $id): array {
    global $actor, $rights;
    check(caseTableReady('saved_views'), 503);
    check(validId($id), 400);
    $row = query('SELECT owner_id,name FROM saved_views WHERE id=?', [$id])->fetch();
    check((bool)$row, 404);
    check($row['owner_id'] === $actor['id'] || $rights['manage'], 403);
    query('DELETE FROM saved_views WHERE id=?', [$id]);
    return eventLog('view.delete', null, $row['name']);
}

function leadHistory(string $id): array {
    $lead = lead($id);
    $events = [];
    if (caseTableReady('lead_stage_events')) {
        foreach (query("SELECT e.id,e.from_stage fromStage,e.to_stage toStage,e.from_status fromStatus,e.to_status toStatus,u.name actorName,CONCAT(REPLACE(e.created_at,' ','T'),'Z') createdAt FROM lead_stage_events e LEFT JOIN users u ON u.id=e.actor_id WHERE e.lead_id=? ORDER BY e.created_at DESC LIMIT 50", [$id]) as $row) {
            $row['type'] = 'stage';
            $events[] = $row;
        }
    }
    if (caseTableReady('lead_assignment_history')) {
        foreach (query("SELECT h.id,fu.name fromUser,tu.name toUser,u.name actorName,h.reason,CONCAT(REPLACE(h.created_at,' ','T'),'Z') createdAt FROM lead_assignment_history h LEFT JOIN users u ON u.id=h.actor_id LEFT JOIN users fu ON fu.id=h.from_user_id LEFT JOIN users tu ON tu.id=h.to_user_id WHERE h.lead_id=? ORDER BY h.created_at DESC LIMIT 50", [$id]) as $row) {
            $row['type'] = 'assignment';
            $events[] = $row;
        }
    }
    foreach (query("SELECT a.id,a.kind,a.label,a.detail,u.name actorName,CONCAT(REPLACE(a.created_at,' ','T'),'Z') createdAt FROM crm_activity a LEFT JOIN users u ON u.id=a.actor_id WHERE a.lead_id=? ORDER BY a.created_at DESC LIMIT 50", [$id]) as $row) {
        $row['type'] = 'activity';
        $events[] = $row;
    }
    usort($events, fn($a, $b) => strcmp((string) ($b['createdAt'] ?? ''), (string) ($a['createdAt'] ?? '')));
    return ['data' => array_slice($events, 0, 100), 'lead' => $lead];
}

function attachmentRoot(): string {
    $config = function_exists('appConfig') ? appConfig() : [];
    $root = is_string($config['storage_path'] ?? null) && $config['storage_path'] !== '' ? $config['storage_path'] : dirname(__DIR__).'/storage';
    if (!is_dir($root)) @mkdir($root, 0700, true);
    return realpath($root) ?: $root;
}

function leadSubresource(string $id, string $resource, string $extra, string $method, array $body) {
    $lead = lead($id); // server-side scope and 404
    if ($resource === 'history') {
        check($method === 'GET', 405);
        return leadHistory($id);
    }
    if ($resource === 'attachments' && $extra === '' && $method === 'GET') {
        $rows = query("SELECT a.id,a.original_name originalName,a.mime_type mimeType,a.size_bytes sizeBytes,u.name uploadedByName,CONCAT(REPLACE(a.created_at,' ','T'),'Z') createdAt FROM lead_attachments a LEFT JOIN users u ON u.id=a.uploaded_by WHERE a.lead_id=? ORDER BY a.created_at DESC", [$id])->fetchAll();
        return ['data' => $rows];
    }
    if ($resource === 'attachments' && $extra === '' && $method === 'POST') return uploadAttachment($id);
    if ($resource === 'attachments' && preg_match('#^/([^/]+)(/download)?$#D', $extra, $m)) {
        $attachmentId = $m[1];
        check(validId($attachmentId), 400);
        $attachment = query('SELECT * FROM lead_attachments WHERE id=? AND lead_id=?', [$attachmentId, $id])->fetch();
        check((bool) $attachment, 404, 'پیوست یافت نشد.');
        if (!empty($m[2])) return downloadAttachment($attachmentId, $attachment);
        check($method === 'DELETE', 405);
        global $actor, $rights;
        check($attachment['uploaded_by'] === $actor['id'] || $rights['manage'], 403);
        $full = attachmentRoot().DIRECTORY_SEPARATOR.$attachment['stored_name'];
        if (is_file($full)) @unlink($full);
        query('DELETE FROM lead_attachments WHERE id=?', [$attachmentId]);
        return eventLog('attachment.delete', $id, $attachment['original_name']);
    }
    throw new ApiFailure('مسیر پیوست نامعتبر است.', 404);
}

function uploadAttachment(string $leadId): array {
    global $actor;
    check(caseTableReady('lead_attachments'), 503, 'جدول پیوست‌ها هنوز مهاجرت نشده است.');
    check(isset($_FILES['file']) && is_array($_FILES['file']), 400, 'فایل پیوست ارسال نشده است.');
    $file = $_FILES['file'];
    check(($file['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_OK, 400, 'آپلود فایل کامل نشد یا حجم آن بیش از حد مجاز است.');
    check(($file['size'] ?? 0) > 0 && $file['size'] <= 5 * 1024 * 1024, 413, 'حداکثر حجم پیوست ۵ مگابایت است.');
    $original = trim((string) ($file['name'] ?? 'file'));
    check(mb_strlen($original) <= 255 && !preg_match('/[\r\n\x00]/', $original), 400, 'نام فایل نامعتبر است.');
    $ext = strtolower(pathinfo($original, PATHINFO_EXTENSION));
    $allowed = [
        'pdf' => ['application/pdf'],
        'png' => ['image/png'], 'jpg' => ['image/jpeg'], 'jpeg' => ['image/jpeg'], 'webp' => ['image/webp'],
        'xlsx' => ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/zip'],
        'xls' => ['application/vnd.ms-excel', 'application/octet-stream'],
        'csv' => ['text/csv', 'text/plain', 'application/csv'],
        'txt' => ['text/plain'],
        'docx' => ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/zip'],
    ];
    check(isset($allowed[$ext]), 415, 'نوع فایل مجاز نیست.');
    $mime = function_exists('finfo_open') ? (finfo_file(finfo_open(FILEINFO_MIME_TYPE), $file['tmp_name']) ?: '') : ($file['type'] ?? '');
    check(in_array($mime, $allowed[$ext], true) || in_array($mime, ['application/octet-stream', 'inode/x-empty'], true) === false && $ext === 'csv' && str_starts_with($mime, 'text/'), 415, 'محتوای فایل با پسوند آن سازگار نیست.');
    $head = (string) file_get_contents($file['tmp_name'], false, null, 0, 8192);
    check(!preg_match('/<\?php|<script\s+language=["\']?php/i', $head), 415, 'محتوای ناامن در فایل شناسایی شد.');
    $stored = $leadId.'/'.uuid().'.'.$ext;
    $full = attachmentRoot().DIRECTORY_SEPARATOR.$stored;
    if (!is_dir(dirname($full))) @mkdir(dirname($full), 0700, true);
    check(move_uploaded_file($file['tmp_name'], $full), 500, 'ذخیره فایل روی سرور انجام نشد.');
    $id = uuid();
    query('INSERT INTO lead_attachments(id,lead_id,uploaded_by,original_name,stored_name,mime_type,size_bytes) VALUES(?,?,?,?,?,?,?)',
        [$id, $leadId, $actor['id'], $original, $stored, $mime ?: $allowed[$ext][0], (int) $file['size']]);
    touchActivity($leadId);
    return eventLog('attachment.upload', $leadId, $original) + ['data' => ['id' => $id, 'originalName' => $original, 'sizeBytes' => (int) $file['size']]];
}

function downloadAttachment(string $id, ?array $known = null): array {
    global $db;
    $attachment = $known ?? query('SELECT * FROM lead_attachments WHERE id=?', [$id])->fetch();
    check((bool)$attachment, 404);
    lead($attachment['lead_id']); // access control
    $root = attachmentRoot();
    $full = $root.DIRECTORY_SEPARATOR.$attachment['stored_name'];
    $real = realpath($full);
    check($real !== false && str_starts_with($real, realpath($root) ?: $root), 404);
    if ($db->inTransaction()) $db->commit();
    while (ob_get_level() > 0) ob_end_clean();
    header('Content-Type: '.($attachment['mime_type'] ?: 'application/octet-stream'));
    header('Content-Length: '.filesize($real));
    header('Content-Disposition: attachment; filename="'.rawurlencode($attachment['original_name']).'"; filename*=UTF-8\'\''.rawurlencode($attachment['original_name']));
    header('X-Content-Type-Options: nosniff');
    readfile($real);
    exit;
}

function bulkLeads(array $body): array {
    global $actor, $rights, $settings;
    check(caseTableReady('bulk_operations') && caseTableReady('bulk_operation_items'), 503, 'جداول عملیات گروهی هنوز مهاجرت نشده‌اند.');
    $action = (string) ($body['action'] ?? '');
    $allowed = ['assign', 'stage', 'priority', 'entity', 'add_tag', 'remove_tag', 'add_note', 'archive', 'restore'];
    check(in_array($action, $allowed, true), 400, 'نوع عملیات گروهی معتبر نیست.');
    if (in_array($action, ['assign', 'stage', 'priority', 'entity', 'add_tag', 'remove_tag'], true)) check($rights['assign'], 403);
    if (in_array($action, ['archive', 'restore'], true)) check($rights['archive'], 403);
    if ($action === 'add_note') check($rights['activities'], 403, 'مجوز ثبت یادداشت گروهی ندارید.');

    $requestId = $body['requestId'] ?? null;
    if ($requestId !== null && $requestId !== '') {
        check(validId($requestId), 400, 'شناسه اجرای عملیات نامعتبر است.');
        $previous = query('SELECT * FROM bulk_operations WHERE request_key=? AND actor_id=?', [$requestId, $actor['id']])->fetch();
        if ($previous) {
            $items = query('SELECT lead_id leadId,status,error FROM bulk_operation_items WHERE operation_id=? ORDER BY created_at', [$previous['id']])->fetchAll();
            return ['operationId' => $previous['id'], 'requestId' => $requestId, 'replay' => true, 'dryRun' => (bool) $previous['dry_run'],
                'total' => (int) $previous['total'], 'succeeded' => (int) $previous['succeeded'], 'failed' => (int) $previous['failed'],
                'message' => 'عملیات گروهی: '.(int) $previous['succeeded'].' موفق، '.(int) $previous['failed'].' ناموفق.', 'results' => $items];
        }
    }

    $value = $body['value'] ?? null;
    $tags = array_values(array_filter((array) ($body['tags'] ?? ($value !== null ? [$value] : [])), 'is_string'));
    $note = trim((string) ($body['note'] ?? ''));
    if ($action === 'assign') { check(is_string($value) && validId($value), 400, 'کارشناس مقصد معتبر نیست.'); check((bool) query("SELECT 1 FROM users WHERE id=? AND status='active'", [$value])->fetchColumn(), 400, 'کارشناس مقصد فعال نیست.'); }
    if ($action === 'stage') check(is_string($value) && in_array($value, $settings['config']['forms']['contactStages'], true), 400, 'مرحله انتخاب‌شده مجاز نیست.');
    if ($action === 'priority') check(is_string($value) && in_array($value, $settings['config']['forms']['priorities'], true), 400, 'اولویت انتخاب‌شده مجاز نیست.');
    if ($action === 'entity') check(in_array($value, ['حقیقی', 'حقوقی'], true), 400, 'نوع شخصیت معتبر نیست.');
    if (in_array($action, ['add_tag', 'remove_tag'], true)) check(count($tags) > 0, 400, 'حداقل یک برچسب وارد کنید.');
    if ($action === 'add_note') check($note !== '' && mb_strlen($note) <= 8000, 400, 'متن یادداشت باید بین ۱ تا ۸۰۰۰ نویسه باشد.');

    $ids = [];
    if (!empty($body['filters'])) {
        parse_str(is_string($body['filters']) ? $body['filters'] : http_build_query($body['filters']), $params);
        [$where, $args] = conditions($params);
        $ids = query("SELECT l.id FROM leads l WHERE $where LIMIT 2001", $args)->fetchAll(PDO::FETCH_COLUMN);
        check(count($ids) <= 2000, 413, 'نتایج فیلتر بیش از ۲۰۰۰ رکورد است؛ محدوده را تنگ‌تر کنید.');
    } else {
        check(is_array($body['ids'] ?? null), 400, 'فهرست رکورد یا فیلتر عملیات مشخص نشده است.');
        foreach ($body['ids'] as $candidate) {
            check(is_string($candidate) && validId($candidate), 400, 'شناسه رکورد نامعتبر است.');
            $ids[] = $candidate;
        }
        $ids = array_values(array_unique($ids));
        check(count($ids) > 0 && count($ids) <= 2000, 413, 'عملیات گروهی حداکثر روی ۲۰۰۰ رکورد مجاز است.');
    }

    $dryRun = !empty($body['dryRun']);
    $operationId = uuid();
    query('INSERT INTO bulk_operations(id,request_key,actor_id,action,params_json,dry_run,total) VALUES(?,?,?,?,?,?,?)',
        [$operationId, $requestId ?: null, $actor['id'], $action, json_encode(['value' => $value, 'tags' => $tags, 'note' => $note ? mb_substr($note, 0, 500) : null, 'filters' => $body['filters'] ?? null], JSON_UNESCAPED_UNICODE), $dryRun ? 1 : 0, count($ids)]);

    $results = [];
    $succeeded = 0;
    $failed = 0;
    foreach ($ids as $leadId) {
        $savepoint = false;
        try {
            $row = lead($leadId); // server-side per-record scope
            if ($dryRun) {
                $succeeded++;
                $results[] = ['leadId' => $leadId, 'status' => 'valid'];
                query('INSERT INTO bulk_operation_items(id,operation_id,lead_id,status) VALUES(?,?,?,?)', [uuid(), $operationId, $leadId, 'preview']);
                continue;
            }
            query('SAVEPOINT bulk_item');
            $savepoint = true;
            switch ($action) {
                case 'assign': saveLead(['assignedTo' => $value], $row); break;
                case 'stage': saveLead(['contactStage' => $value], $row); break;
                case 'priority': saveLead(['priority' => $value], $row); break;
                case 'entity': saveLead(['accountType' => $value], $row); break;
                case 'add_tag': saveCaseExtras($leadId, ['tags' => array_values(array_unique(array_merge($row['tags'] ?? [], $tags)))]); break;
                case 'remove_tag': saveCaseExtras($leadId, ['tags' => array_values(array_diff($row['tags'] ?? [], $tags))]); break;
                case 'add_note':
                    query('INSERT INTO lead_comments(id,lead_id,user_id,report_id,body) VALUES(?,?,?,NULL,?)', [uuid(), $leadId, $actor['id'], $note]);
                    touchActivity($leadId);
                    break;
                case 'archive': saveLead([], $row, null, 'archived'); break;
                case 'restore': saveLead([], $row, null, null); break;
            }
            if (in_array($action, ['assign', 'stage', 'priority', 'entity', 'archive', 'restore'], true)) {
                $after = leadAfterAuthorizedMutation($leadId);
                recordLeadHistory($row, $after, $actor['id']);
                touchActivity($leadId);
            }
            query('INSERT INTO bulk_operation_items(id,operation_id,lead_id,status) VALUES(?,?,?,?)', [uuid(), $operationId, $leadId, 'success']);
            query('RELEASE SAVEPOINT bulk_item');
            $succeeded++;
            $results[] = ['leadId' => $leadId, 'status' => 'success'];
        } catch (Throwable $error) {
            if ($savepoint && $db->inTransaction()) {
                try { query('ROLLBACK TO SAVEPOINT bulk_item'); } catch (Throwable) {}
            }
            $failed++;
            $message = $error instanceof ApiFailure ? $error->getMessage() : 'خطای داخلی رکورد';
            $results[] = ['leadId' => $leadId, 'status' => 'failed', 'error' => $message];
            try { query('INSERT INTO bulk_operation_items(id,operation_id,lead_id,status,error) VALUES(?,?,?,?,?)', [uuid(), $operationId, $leadId, 'failed', mb_substr($message, 0, 480)]); } catch (Throwable) {}
        }
    }
    query('UPDATE bulk_operations SET succeeded=?,failed=? WHERE id=?', [$succeeded, $failed, $operationId]);
    eventLog('bulk.'.$action, null, "موفق=$succeeded ناموفق=$failed");
    return ['operationId' => $operationId, 'requestId' => $requestId, 'dryRun' => $dryRun, 'total' => count($ids), 'succeeded' => $succeeded, 'failed' => $failed,
        'message' => 'عملیات گروهی: '.$succeeded.' موفق، '.$failed.' ناموفق.', 'results' => array_slice($results, 0, 200)];
}
