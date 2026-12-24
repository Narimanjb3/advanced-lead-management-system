<?php
declare(strict_types=1);

// Integrated Lead + Assignee + Follow-up Excel Import Workflow (migration 006).
// Endpoints:
//   POST /api/excel/preview  -> dry validation, assignee/lead resolution, change diff, and report impact preview.
//   POST /api/excel/commit   -> idempotent execution with follow-up deduplication and batch audit logging.
// Existing POST /api/leads/import remains intact for backward compatibility.

const EXCEL_MAX_BATCH_ROWS = 2000;

function excelIntegratedDispatch(string $method, string $path, array $body): ?array {
    if ($path === '/api/excel/preview' && $method === 'POST') return runIntegratedExcel($body, true);
    if ($path === '/api/excel/commit' && $method === 'POST') return runIntegratedExcel($body, false);
    if ($path === '/api/excel/batches' && $method === 'GET') return listExcelBatches();
    return null;
}

function listExcelBatches(): array {
    global $rights;
    check(!empty($rights['reports']) || !empty($rights['import']) || !empty($rights['sync']), 403);
    check(caseTableReady('excel_import_batches'), 503, 'جدول سوابق اکسل یکپارچه (مهاجرت ۰۰۶) هنوز ایجاد نشده است.');
    $rows = query(
        "SELECT b.id,b.filename,b.mode,b.row_scope rowScope,b.actor_id actorId,u.name actorName,
         b.total_rows totalRows,b.leads_created leadsCreated,b.leads_updated leadsUpdated,
         b.followups_created followupsCreated,b.followups_deduped followupsDeduped,
         b.needs_review needsReview,b.error_count errorCount,b.report_impact_json reportImpactJson,
         CONCAT(REPLACE(b.created_at,' ','T'),'Z') createdAt
         FROM excel_import_batches b LEFT JOIN users u ON u.id=b.actor_id
         ORDER BY b.created_at DESC LIMIT 50"
    )->fetchAll();
    foreach ($rows as &$r) {
        $r['reportImpact'] = $r['reportImpactJson'] ? json_decode((string) $r['reportImpactJson'], true) : null;
        unset($r['reportImpactJson']);
    }
    return ['data' => $rows];
}

function resolveAssigneeForExcel(array $row, array $activeUsers): array {
    $id = trim((string) ($row['assigneeId'] ?? ''));
    $email = strtolower(trim((string) ($row['assigneeEmail'] ?? '')));
    $name = trim((string) ($row['assigneeName'] ?? ''));
    if ($id === '' && $email === '' && $name === '') {
        return ['status' => 'none', 'user' => null, 'reason' => null];
    }
    if ($id !== '') {
        if (!validId($id)) return ['status' => 'invalid', 'user' => null, 'reason' => 'شناسه UUID مسئول معتبر نیست.'];
        foreach ($activeUsers as $u) {
            if ($u['id'] === $id) return ['status' => 'resolved', 'user' => $u, 'reason' => null];
        }
        return ['status' => 'needs_review', 'user' => null, 'reason' => 'کاربر با این شناسه یافت نشد یا غیرفعال است.'];
    }
    if ($email !== '') {
        foreach ($activeUsers as $u) {
            if (strtolower($u['email']) === $email) return ['status' => 'resolved', 'user' => $u, 'reason' => null];
        }
        return ['status' => 'needs_review', 'user' => null, 'reason' => 'کاربر فعالی با این ایمیل یافت نشد.'];
    }
    // Name matching is allowed ONLY when unambiguous among active users; duplicates always go to manual review.
    $matches = array_values(array_filter($activeUsers, fn($u) => mb_strtolower(trim($u['name'])) === mb_strtolower($name)));
    if (count($matches) === 1) return ['status' => 'resolved', 'user' => $matches[0], 'reason' => null];
    if (count($matches) > 1) return ['status' => 'needs_review', 'user' => null, 'reason' => 'نام مسئول بین چند کاربر فعال مشترک است؛ از ایمیل یا UUID استفاده کنید.'];
    return ['status' => 'needs_review', 'user' => null, 'reason' => 'مسئول با این نام یافت نشد؛ برای تطبیق دقیق ایمیل وارد کنید.'];
}

function sanitizeLeadFieldsForExcel(array $rawFields, array $allowed): array {
    $out = [];
    foreach ($rawFields as $key => $val) {
        if (!isset($allowed[$key])) continue;
        if ($val === null) { $out[$key] = ''; continue; }
        if (!is_scalar($val)) continue;
        $str = trim((string) $val);
        // Strip leading apostrophe added by spreadsheet formula protection if present, without losing leading zeroes.
        if (str_starts_with($str, "'") && strlen($str) > 1 && preg_match('/^[=+\-@0]/', substr($str, 1))) {
            $str = substr($str, 1);
        }
        $out[$key] = $str;
    }
    return $out;
}

function runIntegratedExcel(array $body, bool $preview): array {
    if ($preview) return runIntegratedExcelOperation($body, true);
    validateIntegratedExcelRows($body['rows'] ?? null);
    // public/index.php owns the request transaction; the request key and all
    // row writes commit together or roll back together at that boundary.
    return runIntegratedExcelOperation($body, false);
}

function validateIntegratedExcelRows(mixed $rows): void {
    $rowCount = is_array($rows) ? count($rows) : 0;
    check($rowCount > 0 && $rowCount <= EXCEL_MAX_BATCH_ROWS, 413, 'هر نوبت ورود باید بین ۱ تا ۲۰۰۰ ردیف داشته باشد؛ هیچ ردیفی ثبت نشد. فایل بزرگ‌تر را به بخش‌های حداکثر ۲۰۰۰ ردیفی تقسیم کنید.');
}

function runIntegratedExcelOperation(array $body, bool $preview): array {
    global $rights, $actor, $contract, $settings;
    $mode = (string) ($body['mode'] ?? 'upsert');
    check(in_array($mode, ['create_only', 'update_only', 'upsert'], true), 400, 'حالت عملیات باید create_only، update_only یا upsert باشد.');
    $rowScope = (string) ($body['rowScope'] ?? 'combined');
    check(in_array($rowScope, ['lead_only', 'followup_only', 'combined'], true), 400, 'دامنه ردیف باید lead_only، followup_only یا combined باشد.');
    $emptyPolicy = (string) ($body['emptyPolicy'] ?? 'ignore_empty');
    check(in_array($emptyPolicy, ['ignore_empty', 'fill_empty', 'overwrite_empty'], true), 400, 'سیاست خانه‌های خالی معتبر نیست.');

    $canCreate = $mode === 'create_only' || $mode === 'upsert';
    $canUpdate = $mode === 'update_only' || $mode === 'upsert';
    if ($rowScope !== 'followup_only') {
        if ($canCreate) check(!empty($rights['import']), 403, 'مجوز ورود (ایجاد) اکسل ندارید.');
        if ($canUpdate) check(!empty($rights['sync']), 403, 'مجوز به‌روزرسانی اکسل ندارید.');
    } else {
        check(!empty($rights['import']) || !empty($rights['sync']) || !empty($rights['followups']), 403, 'مجوز ورود پیگیری از اکسل ندارید.');
    }

    if (!$preview && $emptyPolicy === 'overwrite_empty') {
        check(!empty($body['confirmDestructive']), 409, 'بازنویسی مقادیر موجود با خانه‌های خالی نیازمند تأیید صریح (confirmDestructive=true) است.');
    }

    $rows = $body['rows'] ?? null;
    validateIntegratedExcelRows($rows);

    $requestId = isset($body['requestId']) && is_string($body['requestId']) && trim($body['requestId']) !== '' ? trim($body['requestId']) : null;
    if (!$preview && $requestId !== null) {
        check(validId($requestId), 400, 'شناسه یکتای درخواست (requestId) معتبر نیست.');
        if (caseTableReady('excel_import_batches')) {
            $prev = query('SELECT * FROM excel_import_batches WHERE request_key=?', [$requestId])->fetch();
            if ($prev) {
                check((string) $prev['actor_id'] === (string) $actor['id'], 409, 'شناسهٔ دستهٔ اکسل قبلاً برای کاربر دیگری استفاده شده است.');
                return [
                    'batchId' => $prev['id'],
                    'replay' => true,
                    'preview' => false,
                    'summary' => [
                        'totalRows' => (int) $prev['total_rows'],
                        'leadsCreated' => (int) $prev['leads_created'],
                        'leadsUpdated' => (int) $prev['leads_updated'],
                        'followupsCreated' => (int) $prev['followups_created'],
                        'followupsDeduped' => (int) $prev['followups_deduped'],
                        'needsReview' => (int) $prev['needs_review'],
                        'invalid' => (int) $prev['error_count'],
                    ],
                    'reportImpact' => $prev['report_impact_json'] ? json_decode((string) $prev['report_impact_json'], true) : null,
                ];
            }
        }
    }

    $allowed = array_flip(array_column($contract['exportColumns'], 0));
    $activeUsers = query("SELECT id,name,email,role,team_id teamId FROM users WHERE status='active'")->fetchAll();
    $scopeCondition = scopeSqlFor('l', 'assigned_to');

    $summary = [
        'totalRows' => count($rows),
        'ready' => 0,
        'leadsCreated' => 0,
        'leadsUpdated' => 0,
        'followupsCreated' => 0,
        'followupsDeduped' => 0,
        'needsReview' => 0,
        'invalid' => 0,
    ];
    $rowResults = [];
    $affectedAssignees = [];
    $overdueAdded = 0;
    $todayJalali = today();
    $seenTargets = [];

    foreach ($rows as $idx => $rawRow) {
        $rowNumber = is_array($rawRow) && isset($rawRow['row']) ? (int) $rawRow['row'] : ($idx + 2);
        if (!is_array($rawRow)) {
            $summary['invalid']++;
            $rowResults[] = ['row' => $rowNumber, 'status' => 'invalid', 'reason' => 'ساختار ردیف نامعتبر است.'];
            continue;
        }
        $fields = sanitizeLeadFieldsForExcel(is_array($rawRow['fields'] ?? null) ? $rawRow['fields'] : [], $allowed);
        $followupIn = is_array($rawRow['followup'] ?? null) ? $rawRow['followup'] : null;
        $hasFollowup = $followupIn !== null && (trim((string) ($followupIn['title'] ?? '')) !== '' || trim((string) ($followupIn['dueDate'] ?? '')) !== '');

        $leadUuid = isset($rawRow['id']) && is_string($rawRow['id']) && trim($rawRow['id']) !== '' ? strtolower(trim($rawRow['id'])) : null;
        if ($leadUuid !== null && !validId($leadUuid)) {
            $summary['invalid']++;
            $rowResults[] = ['row' => $rowNumber, 'status' => 'invalid', 'field' => 'id', 'reason' => 'قالب UUID پرونده معتبر نیست.'];
            continue;
        }

        // Validate Jalali dates upfront.
        try {
            if (!empty($fields['nextActionDate'])) $fields['nextActionDate'] = validateJalaliOptional($fields['nextActionDate']) ?? '';
            $fupDueDate = null;
            if ($hasFollowup) {
                $fupDueDate = validateJalaliOptional((string) ($followupIn['dueDate'] ?? ''));
                check($fupDueDate !== null, 400, 'تاریخ سررسید پیگیری معتبر نیست؛ قالب YYYY/MM/DD شمسی لازم است.');
            }
        } catch (ApiFailure $dateErr) {
            $summary['invalid']++;
            $rowResults[] = ['row' => $rowNumber, 'status' => 'invalid', 'field' => 'date', 'reason' => $dateErr->getMessage()];
            continue;
        }

        // 1. Resolve assignee safely.
        $assigneeRes = resolveAssigneeForExcel($rawRow, $activeUsers);
        if ($assigneeRes['status'] === 'invalid') {
            $summary['invalid']++;
            $rowResults[] = ['row' => $rowNumber, 'status' => 'invalid', 'field' => 'assignee', 'reason' => $assigneeRes['reason']];
            continue;
        }
        if ($assigneeRes['status'] === 'needs_review') {
            $summary['needsReview']++;
            $rowResults[] = ['row' => $rowNumber, 'status' => 'needs_review', 'field' => 'assignee', 'reason' => $assigneeRes['reason']];
            continue;
        }
        $targetAssignee = $assigneeRes['user'];
        if ($targetAssignee !== null && !canAssignTo($targetAssignee['id'])) {
            $summary['invalid']++;
            $rowResults[] = ['row' => $rowNumber, 'status' => 'invalid', 'field' => 'assignee', 'reason' => 'مجوز تخصیص پرونده یا پیگیری به این کارشناس را ندارید.'];
            continue;
        }

        // 2. Match existing lead without risking wrong attachment.
        [$codeKey, $mobileKey] = keyFields($fields);
        $matchedIds = [];
        if ($leadUuid || $codeKey || $mobileKey) {
            $matchedIds = query(
                'SELECT id FROM leads WHERE (id IS NOT NULL AND id=?) OR (tracking_key IS NOT NULL AND tracking_key=?) OR (mobile_key IS NOT NULL AND mobile_key=?)',
                [$leadUuid, $codeKey, $mobileKey]
            )->fetchAll(PDO::FETCH_COLUMN);
        }
        if (count($matchedIds) > 1 || ($leadUuid && $matchedIds && $matchedIds[0] !== $leadUuid)) {
            $summary['needsReview']++;
            $rowResults[] = ['row' => $rowNumber, 'status' => 'needs_review', 'field' => 'identity', 'reason' => 'تطبیق مبهم بین شناسه، کد پیگیری و شماره همراه؛ به بررسی دستی ارسال شد.'];
            continue;
        }

        $matchedId = $matchedIds[0] ?? null;
        $existingLead = null;
        if ($matchedId) {
            $inScope = query("SELECT id FROM leads l WHERE $scopeCondition AND l.id=?", [$matchedId])->fetchColumn();
            if (!$inScope) {
                $summary['invalid']++;
                $rowResults[] = ['row' => $rowNumber, 'status' => 'invalid', 'field' => 'scope', 'reason' => 'پرونده منطبق خارج از محدوده دسترسی شما است.'];
                continue;
            }
            $existingLead = lead($matchedId);
            if ($existingLead['status'] === 'archived') {
                $summary['needsReview']++;
                $rowResults[] = ['row' => $rowNumber, 'status' => 'needs_review', 'field' => 'status', 'reason' => 'پرونده منطبق بایگانی شده است و تغییر داده نمی‌شود.'];
                continue;
            }
        }

        // 3. Enforce rowScope & mode rules.
        $leadAction = 'none';
        $leadChanges = [];
        if ($rowScope === 'followup_only') {
            if (!$existingLead) {
                $summary['needsReview']++;
                $rowResults[] = ['row' => $rowNumber, 'status' => 'needs_review', 'field' => 'lead', 'reason' => 'پرونده‌ای برای اتصال این پیگیری یافت نشد؛ از اتصال اشتباه جلوگیری شد.'];
                continue;
            }
            if (!$hasFollowup) {
                $summary['invalid']++;
                $rowResults[] = ['row' => $rowNumber, 'status' => 'invalid', 'field' => 'followup', 'reason' => 'اطلاعات پیگیری در این ردیف وارد نشده است.'];
                continue;
            }
        } else {
            if ($existingLead) {
                if ($mode === 'create_only') {
                    $summary['needsReview']++;
                    $rowResults[] = ['row' => $rowNumber, 'status' => 'needs_review', 'field' => 'duplicate', 'reason' => 'پرونده تکراری در حالت «فقط ایجاد» رد شد.'];
                    continue;
                }
                if (isset($seenTargets[$matchedId])) {
                    $summary['needsReview']++;
                    $rowResults[] = ['row' => $rowNumber, 'status' => 'needs_review', 'field' => 'duplicate', 'reason' => 'پرونده در همین فایل تکرار شده است؛ نیاز به بررسی دستی دارد.'];
                    continue;
                }
                foreach ($fields as $key => $val) {
                    $oldVal = $existingLead[$key] ?? null;
                    if ($val === '') {
                        if ($emptyPolicy === 'overwrite_empty' && $oldVal !== null) $leadChanges[$key] = '';
                        continue;
                    }
                    if ($oldVal === $val) continue;
                    if ($emptyPolicy === 'fill_empty' && $oldVal !== null && $oldVal !== '') continue;
                    $leadChanges[$key] = $val;
                }
                if ($targetAssignee !== null && $targetAssignee['id'] !== $existingLead['assignedTo']) {
                    $leadChanges['assignedTo'] = $targetAssignee['id'];
                }
                if ($leadChanges) $leadAction = 'update';
            } else {
                if ($mode === 'update_only') {
                    $summary['needsReview']++;
                    $rowResults[] = ['row' => $rowNumber, 'status' => 'needs_review', 'field' => 'missing', 'reason' => 'پرونده‌ای در حالت «فقط به‌روزرسانی» یافت نشد.'];
                    continue;
                }
                $nonEmpty = array_filter($fields, fn($v) => $v !== '');
                if (empty($nonEmpty['fullName'])) {
                    $summary['invalid']++;
                    $rowResults[] = ['row' => $rowNumber, 'status' => 'invalid', 'field' => 'fullName', 'reason' => 'برای ایجاد پرونده جدید، «نام و نام خانوادگی» الزامی است.'];
                    continue;
                }
                $leadChanges = $nonEmpty;
                if ($targetAssignee !== null) $leadChanges['assignedTo'] = $targetAssignee['id'];
                $leadAction = 'create';
            }
        }

        // 4. Follow-up deduplication check.
        $fupAction = 'none';
        $fupTitle = '';
        $fupType = 'call';
        $fupPriority = 'متوسط';
        $fupDedupe = null;
        if ($hasFollowup && $rowScope !== 'lead_only') {
            $fupTitle = trim((string) ($followupIn['title'] ?? ''));
            if (mb_strlen($fupTitle) < 2) {
                $summary['invalid']++;
                $rowResults[] = ['row' => $rowNumber, 'status' => 'invalid', 'field' => 'followup.title', 'reason' => 'عنوان پیگیری باید حداقل ۲ نویسه باشد.'];
                continue;
            }
            $fupType = (string) ($followupIn['followupType'] ?? 'call');
            if (!in_array($fupType, ALLOWED_FOLLOWUP_TYPES, true)) {
                $summary['invalid']++;
                $rowResults[] = ['row' => $rowNumber, 'status' => 'invalid', 'field' => 'followup.followupType', 'reason' => 'نوع پیگیری مجاز نیست.'];
                continue;
            }
            $fupPriority = (string) ($followupIn['priority'] ?? 'متوسط');
            if ($existingLead && caseTableReady('followups')) {
                $fupDedupe = followupDedupeHash($existingLead['id'], $fupDueDate, $fupType, $fupTitle);
                $dupExists = (bool) query('SELECT 1 FROM followups WHERE dedupe_key=?', [$fupDedupe])->fetchColumn();
                $fupAction = $dupExists ? 'deduped' : 'create';
            } else {
                $fupAction = 'create';
            }
        }

        // 5. Commit or record preview.
        if ($preview) {
            $summary['ready']++;
            if ($leadAction === 'create') $summary['leadsCreated']++;
            if ($leadAction === 'update') $summary['leadsUpdated']++;
            if ($fupAction === 'create') {
                $summary['followupsCreated']++;
                if ($fupDueDate !== null && $fupDueDate < $todayJalali) $overdueAdded++;
            }
            if ($fupAction === 'deduped') $summary['followupsDeduped']++;
            if ($targetAssignee) $affectedAssignees[$targetAssignee['id']] = $targetAssignee['name'];
            $rowResults[] = [
                'row' => $rowNumber,
                'status' => 'ready',
                'leadAction' => $leadAction,
                'followupAction' => $fupAction,
                'leadId' => $existingLead['id'] ?? null,
                'assigneeName' => $targetAssignee['name'] ?? ($existingLead['assigneeName'] ?? null),
                'changedFields' => array_keys($leadChanges),
            ];
            if ($matchedId) $seenTargets[$matchedId] = true;
            continue;
        }

        try {
            $targetLeadId = $existingLead['id'] ?? null;
            if ($leadAction === 'create') {
                $targetLeadId = saveLead($leadChanges, null, $leadUuid);
                touchActivity($targetLeadId);
                $summary['leadsCreated']++;
            } elseif ($leadAction === 'update' && $existingLead) {
                saveLead($leadChanges, $existingLead);
                $afterLead = leadAfterAuthorizedMutation($existingLead['id']);
                recordLeadHistory($existingLead, $afterLead, $actor['id']);
                touchActivity($existingLead['id']);
                $summary['leadsUpdated']++;
            }
            if ($targetLeadId) $seenTargets[$targetLeadId] = true;

            if ($fupAction === 'create' && $targetLeadId && caseTableReady('followups')) {
                $ownerId = $targetAssignee['id'] ?? ($existingLead['assignedTo'] ?? $actor['id']);
                $createdFup = createFollowup([
                    'leadId' => $targetLeadId,
                    'ownerId' => $ownerId,
                    'title' => $fupTitle,
                    'description' => trim((string) ($followupIn['description'] ?? '')),
                    'followupType' => $fupType,
                    'priority' => $fupPriority,
                    'dueDate' => $fupDueDate,
                    'skipOnDuplicate' => true,
                    'syncLead' => false,
                ]);
                if (!empty($createdFup['deduped'])) {
                    $summary['followupsDeduped']++;
                    $fupAction = 'deduped';
                } else {
                    $summary['followupsCreated']++;
                    if ($fupDueDate !== null && $fupDueDate < $todayJalali) $overdueAdded++;
                }
            } elseif ($fupAction === 'deduped') {
                $summary['followupsDeduped']++;
            }

            if ($targetAssignee) $affectedAssignees[$targetAssignee['id']] = $targetAssignee['name'];
            $summary['ready']++;
            $rowResults[] = [
                'row' => $rowNumber,
                'status' => 'committed',
                'leadAction' => $leadAction,
                'followupAction' => $fupAction,
                'leadId' => $targetLeadId,
            ];
        } catch (ApiFailure $commitErr) {
            $summary['invalid']++;
            $rowResults[] = ['row' => $rowNumber, 'status' => 'invalid', 'reason' => $commitErr->getMessage()];
        }
    }

    $reportImpact = [
        'affectedReports' => array_values(array_filter([
            ($summary['leadsCreated'] > 0 || $summary['leadsUpdated'] > 0) ? 'گزارش قیف فروش، منابع جذب و نرخ تبدیل (/api/reports و /api/reports/management)' : null,
            !empty($affectedAssignees) ? 'گزارش بار کاری و عملکرد کارشناسان و تیم‌ها' : null,
            $summary['followupsCreated'] > 0 ? 'کارتابل پیگیری‌ها و شاخص پیگیری‌های برنامه‌ریزی‌شده/معوق' : null,
        ])),
        'leadsDelta' => $summary['leadsCreated'],
        'leadsUpdated' => $summary['leadsUpdated'],
        'followupsAdded' => $summary['followupsCreated'],
        'followupsDeduped' => $summary['followupsDeduped'],
        'overdueFollowupsAdded' => $overdueAdded,
        'affectedAssignees' => array_values($affectedAssignees),
        'preservesExistingHistory' => true,
    ];

    $batchId = null;
    if (!$preview && caseTableReady('excel_import_batches')) {
        $batchId = uuid();
        $filename = mb_substr(trim((string) ($body['filename'] ?? 'integrated-import.xlsx')), 0, 250);
        query(
            'INSERT INTO excel_import_batches(id,request_key,filename,mode,row_scope,actor_id,total_rows,leads_created,leads_updated,followups_created,followups_deduped,needs_review,error_count,report_impact_json) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
            [
                $batchId, $requestId, $filename, $mode, $rowScope, $actor['id'],
                $summary['totalRows'], $summary['leadsCreated'], $summary['leadsUpdated'],
                $summary['followupsCreated'], $summary['followupsDeduped'],
                $summary['needsReview'], $summary['invalid'],
                json_encode($reportImpact, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR),
            ]
        );
        query(
            'INSERT INTO import_logs(id,filename,total_rows,inserted_count,updated_count,error_count,imported_by) VALUES(?,?,?,?,?,?,?)',
            [uuid(), $filename, $summary['totalRows'], $summary['leadsCreated'], $summary['leadsUpdated'], $summary['invalid'], $actor['id']]
        );
        eventLog('excel.integrated', null, "leads+{$summary['leadsCreated']}/~{$summary['leadsUpdated']} fups+{$summary['followupsCreated']} review={$summary['needsReview']}");
    }

    return [
        'preview' => $preview,
        'batchId' => $batchId,
        'replay' => false,
        'mode' => $mode,
        'rowScope' => $rowScope,
        'emptyPolicy' => $emptyPolicy,
        'summary' => $summary,
        'reportImpact' => $reportImpact,
        'rows' => array_slice($rowResults, 0, 250),
    ];
}
