<?php
declare(strict_types=1);

// SMS is a consent-gated, phone-handoff workflow. The server never sends SMS and
// never stores recipient phone numbers in campaign history.
function smsTablesReady(): bool {
    return caseTableReady('sms_contact_preferences') && caseTableReady('sms_campaigns') && caseTableReady('sms_campaign_recipients');
}

function smsRequireAccess(): void {
    global $rights;
    check(!empty($rights['sms']), 403, 'دسترسی مرکز پیامک ندارید.');
}

function smsRequireCampaigns(): void {
    check(smsTablesReady(), 503, 'برای صف پیامک و رضایت مخاطب، مهاجرت ۰۱۰ را اجرا کنید.');
}

function smsValidateBody(string $text): string {
    $text = trim($text);
    check($text !== '' && mb_strlen($text) <= 2000, 400, 'متن پیام باید بین ۱ تا ۲۰۰۰ نویسه باشد.');
    preg_match_all('/\{\{([^{}]+)\}\}/u', $text, $matches);
    foreach ($matches[1] as $variable) check(in_array($variable, ['name', 'company'], true), 400, 'متغیر قالب مجاز نیست.');
    $remaining = preg_replace('/\{\{(?:name|company)\}\}/u', '', $text);
    check(!str_contains($remaining, '{{') && !str_contains($remaining, '}}'), 400, 'ساختار متغیر قالب معتبر نیست.');
    return $text;
}

function smsMobile(?string $value): ?string {
    if (!is_string($value) || trim($value) === '') return null;
    $digits = preg_replace('/\D/u', '', latin(trim($value))) ?? '';
    $mobile = preg_replace('/^(0098|98|0)?(9\d{9})$/', '0$2', $digits);
    return is_string($mobile) && preg_match('/^09\d{9}$/D', $mobile) ? $mobile : null;
}

function smsCampaignOwner(array $campaign): bool {
    global $actor, $rights;
    return !empty($rights['manage']) || (string) $campaign['created_by'] === (string) $actor['id'];
}

function smsCampaign(string $id): array {
    global $actor, $rights;
    check(validId($id), 400, 'شناسه کمپین معتبر نیست.');
    $row = query('SELECT id,created_by,title,message_body messageBody,status,created_at createdAt FROM sms_campaigns WHERE id=?', [$id])->fetch();
    check((bool) $row && smsCampaignOwner($row), 404, 'کمپین قابل دسترسی پیدا نشد.');
    return $row;
}

function smsCampaignCounts(string $id): array {
    $row = query("SELECT COUNT(*) total,
        SUM(r.status='pending') pending,
        SUM(r.status='sent_reported') sentReported,
        SUM(r.status='skipped') skipped
        FROM sms_campaign_recipients r JOIN leads l ON l.id=r.lead_id
        WHERE r.campaign_id=? AND l.status='active' AND ".scopeSqlFor('l'), [$id])->fetch() ?: [];
    return ['total' => (int) ($row['total'] ?? 0), 'pending' => (int) ($row['pending'] ?? 0), 'sentReported' => (int) ($row['sentReported'] ?? 0), 'skipped' => (int) ($row['skipped'] ?? 0)];
}

function smsDispatch(string $method, string $path, array $body): ?array {
    global $actor, $rights;
    if (preg_match('#^/api/sms/templates/([^/]+)/duplicate$#D', $path, $match)) {
        smsRequireAccess();
        check(caseTableReady('sms_templates'), 503, 'برای استفاده از قالب‌ها مهاجرت ۰۰۹ را اجرا کنید.');
        check(!empty($rights['sms_templates']) || !empty($rights['manage']), 403, 'دسترسی مدیریت قالب پیامک ندارید.');
        check($method === 'POST', 405);
        $sourceId = $match[1];
        check(validId($sourceId), 400, 'شناسه قالب معتبر نیست.');
        $source = query('SELECT title,body FROM sms_templates WHERE id=?', [$sourceId])->fetch();
        check((bool) $source, 404, 'قالب پیدا نشد.');
        $title = mb_substr($source['title'].' (کپی)', 0, 150);
        $id = $body['requestId'] ?? uuid();
        check(validId($id), 400, 'شناسه درخواست معتبر نیست.');
        $existing = query('SELECT title,body,active,created_by FROM sms_templates WHERE id=?', [$id])->fetch();
        if ($existing) {
            check($existing['created_by'] === $actor['id'] && $existing['title'] === $title && $existing['body'] === $source['body'] && (int) $existing['active'] === 0, 409, 'شناسه درخواست قبلاً برای قالب دیگری استفاده شده است.');
            return ['data' => ['id' => $id], 'replay' => true, 'message' => 'قالب کپی‌شده قبلاً ساخته شده است.'];
        }
        query('INSERT INTO sms_templates(id,title,body,active,created_by) VALUES(?,?,?,?,?)', [$id, $title, $source['body'], 0, $actor['id']]);
        eventLog('settings.edit', null, 'sms-template-duplicate:'.$sourceId.':'.$id);
        return ['data' => ['id' => $id], 'message' => 'نسخه غیرفعال قالب ساخته شد.'];
    }
    if ($path === '/api/sms/templates') {
        check(caseTableReady('sms_templates'), 503, 'برای استفاده از قالب‌ها مهاجرت ۰۰۹ را اجرا کنید.');
        smsRequireAccess();
        if ($method === 'GET') {
            $canManageTemplates = !empty($rights['sms_templates']) || !empty($rights['manage']);
            $filter = $canManageTemplates ? '' : ' WHERE active=1';
            $rows = query('SELECT id,title,body,active,created_by createdBy,updated_at updatedAt FROM sms_templates'.$filter.' ORDER BY title,id LIMIT 500')->fetchAll();
            return ['data' => $rows, 'providerAvailable' => false, 'manualPhoneHandoff' => true];
        }
        check(in_array($method, ['POST', 'PATCH'], true), 405);
        check(!empty($rights['sms_templates']) || !empty($rights['manage']), 403, 'دسترسی مدیریت قالب پیامک ندارید.');
        $title = $body['title'] ?? null;
        $text = $body['body'] ?? null;
        $active = $body['active'] ?? true;
        check(is_string($title) && is_string($text) && is_bool($active));
        $title = trim($title);
        check($title !== '' && mb_strlen($title) <= 150, 400, 'عنوان قالب معتبر نیست.');
        $text = smsValidateBody($text);
        if ($method === 'POST') {
            $id = $body['requestId'] ?? uuid();
            check(validId($id));
            $existing = query('SELECT title,body,active,created_by FROM sms_templates WHERE id=?', [$id])->fetch();
            if ($existing) {
                check($existing['created_by'] === $actor['id'] && $existing['title'] === $title && $existing['body'] === $text && (bool) $existing['active'] === $active, 409, 'شناسه درخواست قبلاً برای قالب دیگری استفاده شده است.');
                return ['data' => ['id' => $id], 'message' => 'قالب ذخیره شد.'];
            }
            query('INSERT INTO sms_templates(id,title,body,active,created_by) VALUES(?,?,?,?,?)', [$id, $title, $text, $active ? 1 : 0, $actor['id']]);
            eventLog('settings.edit', null, 'sms-template-create:'.$id);
        } else {
            $id = $body['id'] ?? null;
            check(validId($id));
            $template = query('SELECT created_by FROM sms_templates WHERE id=?', [$id])->fetch();
            check((bool) $template, 404);
            check(!empty($rights['manage']) || !empty($rights['sms_templates']) || $template['created_by'] === $actor['id'], 403, 'فقط مدیر قالب یا سازنده آن می‌تواند قالب را ویرایش کند.');
            query('UPDATE sms_templates SET title=?,body=?,active=? WHERE id=?', [$title, $text, $active ? 1 : 0, $id]);
            eventLog('settings.edit', null, 'sms-template-edit:'.$id);
        }
        return ['data' => ['id' => $id], 'message' => 'قالب ذخیره شد.'];
    }

    if (preg_match('#^/api/sms/templates/([^/]+)$#D', $path, $match)) {
        smsRequireAccess();
        check(caseTableReady('sms_templates'), 503, 'برای استفاده از قالب‌ها مهاجرت ۰۰۹ را اجرا کنید.');
        check($method === 'DELETE', 405);
        check(!empty($rights['sms_templates']) || !empty($rights['manage']), 403, 'دسترسی مدیریت قالب پیامک ندارید.');
        $id = $match[1];
        check(validId($id), 400, 'شناسه قالب معتبر نیست.');
        $template = query('SELECT id FROM sms_templates WHERE id=?', [$id])->fetch();
        check((bool) $template, 404, 'قالب پیدا نشد.');
        query('DELETE FROM sms_templates WHERE id=?', [$id]);
        eventLog('settings.edit', null, 'sms-template-delete:'.$id);
        return ['data' => ['id' => $id, 'deleted' => true], 'message' => 'قالب حذف شد.'];
    }

    if (preg_match('#^/api/sms/preferences/([^/]+)$#D', $path, $match)) {
        smsRequireAccess();
        smsRequireCampaigns();
        $leadId = $match[1];
        check(validId($leadId), 400, 'شناسه پرونده معتبر نیست.');
        $lead = query('SELECT l.id FROM leads l WHERE l.id=? AND l.status=\'active\' AND '.scopeSqlFor('l'), [$leadId])->fetchColumn();
        check((bool) $lead, 404, 'پرونده قابل دسترسی پیدا نشد.');
        if ($method === 'GET') {
            $row = query('SELECT consent_status status,consent_source source,documented_at documentedAt,updated_at updatedAt FROM sms_contact_preferences WHERE lead_id=?', [$leadId])->fetch();
            return ['data' => $row ?: ['status' => 'unknown', 'source' => null, 'documentedAt' => null, 'updatedAt' => null]];
        }
        check($method === 'PATCH', 405);
        check(($body['documented'] ?? false) === true, 400, 'برای ثبت وضعیت باید تأیید کنید که وضعیت رضایت از مخاطب مستند شده است.');
        $status = $body['status'] ?? null;
        $source = $body['source'] ?? null;
        check(in_array($status, ['granted', 'revoked'], true), 400, 'وضعیت رضایت نامعتبر است.');
        check(in_array($source, ['written', 'phone', 'in_person', 'existing_record'], true), 400, 'منبع ثبت رضایت نامعتبر است.');
        query('INSERT INTO sms_contact_preferences(lead_id,consent_status,consent_source,documented_at,updated_by) VALUES(?,?,?,?,?) ON DUPLICATE KEY UPDATE consent_status=VALUES(consent_status),consent_source=VALUES(consent_source),documented_at=VALUES(documented_at),updated_by=VALUES(updated_by)', [$leadId, $status, $source, gmdate('Y-m-d H:i:s.v'), $actor['id']]);
        eventLog('sms.consent', $leadId, $status.':'.$source);
        return ['data' => ['leadId' => $leadId, 'status' => $status, 'source' => $source], 'message' => 'وضعیت رضایت ثبت شد.'];
    }

    if ($path === '/api/sms/campaigns') {
        smsRequireAccess();
        smsRequireCampaigns();
        if ($method === 'GET') {
            $where = !empty($rights['manage']) ? '1' : 'c.created_by=?';
            $params = !empty($rights['manage']) ? [] : [$actor['id']];
            $rows = query("SELECT c.id,c.title,c.status,c.created_at createdAt,
                SUM(CASE WHEN l.id IS NOT NULL AND r.status='pending' THEN 1 ELSE 0 END) pending,
                SUM(CASE WHEN l.id IS NOT NULL AND r.status='sent_reported' THEN 1 ELSE 0 END) sentReported,
                SUM(CASE WHEN l.id IS NOT NULL AND r.status='skipped' THEN 1 ELSE 0 END) skipped
                FROM sms_campaigns c LEFT JOIN sms_campaign_recipients r ON r.campaign_id=c.id
                LEFT JOIN leads l ON l.id=r.lead_id AND l.status='active' AND ".scopeSqlFor('l')."
                WHERE $where GROUP BY c.id,c.title,c.status,c.created_at ORDER BY c.created_at DESC,c.id DESC LIMIT 100", $params)->fetchAll();
            foreach ($rows as &$row) foreach (['pending', 'sentReported', 'skipped'] as $key) $row[$key] = (int) ($row[$key] ?? 0);
            return ['data' => $rows];
        }
        check($method === 'POST', 405);
        $requestId = $body['requestId'] ?? null;
        $title = is_string($body['title'] ?? null) ? trim($body['title']) : '';
        $templateId = $body['templateId'] ?? null;
        $ids = $body['leadIds'] ?? null;
        check(validId($requestId) && $title !== '' && mb_strlen($title) <= 150, 400, 'شناسه درخواست یا عنوان کمپین معتبر نیست.');
        check(is_array($ids) && count($ids) >= 1 && count($ids) <= 1000, 400, 'هر صف دستی می‌تواند از ۱ تا ۱۰۰۰ پرونده داشته باشد.');
        foreach ($ids as $id) check(validId($id), 400, 'شناسه پرونده در انتخاب گروهی معتبر نیست.');
        $ids = array_values(array_unique($ids));
        check(count($ids) >= 1 && count($ids) <= 1000, 400, 'تعداد انتخاب‌ها معتبر نیست.');
        if ($templateId !== null && $templateId !== '') {
            check(validId($templateId), 400, 'شناسه قالب معتبر نیست.');
            $template = query('SELECT body FROM sms_templates WHERE id=? AND active=1', [$templateId])->fetch();
            check((bool) $template, 404, 'قالب فعال پیدا نشد.');
            $messageBody = (string) $template['body'];
        } else {
            $templateId = null;
            check(is_string($body['messageBody'] ?? null), 400, 'متن پیام الزامی است.');
            $messageBody = smsValidateBody($body['messageBody']);
        }
        $canonicalIds = $ids;
        sort($canonicalIds, SORT_STRING);
        $fingerprint = hash('sha256', json_encode([$title, $templateId, $messageBody, $canonicalIds], JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR), true);
        $existing = query('SELECT id,created_by,request_hash FROM sms_campaigns WHERE id=?', [$requestId])->fetch();
        if ($existing) {
            check($existing['created_by'] === $actor['id'] && hash_equals((string) $existing['request_hash'], $fingerprint), 409, 'شناسه درخواست قبلاً برای کمپین دیگری استفاده شده است.');
            return ['data' => ['id' => $requestId] + smsCampaignCounts($requestId), 'replay' => true, 'manualPhoneHandoff' => true];
        }
        $marks = implode(',', array_fill(0, count($ids), '?'));
        $rows = query("SELECT l.id,l.full_name fullName,l.mobile_phone mobilePhone,l.company_name companyName,p.consent_status consentStatus
            FROM leads l LEFT JOIN sms_contact_preferences p ON p.lead_id=l.id
            WHERE l.id IN ($marks) AND l.status='active' AND ".scopeSqlFor('l')." ORDER BY l.id", $ids)->fetchAll();
        check(count($rows) === count($ids), 404, 'یک یا چند پرونده قابل دسترسی پیدا نشد.');
        $phoneCounts = [];
        foreach ($rows as $row) {
            $phone = smsMobile($row['mobilePhone'] ?? null);
            if ($phone !== null) $phoneCounts[$phone] = ($phoneCounts[$phone] ?? 0) + 1;
        }
        query("INSERT INTO sms_campaigns(id,created_by,template_id,title,message_body,request_hash,status) VALUES(?,?,?,?,?,?,'active')", [$requestId, $actor['id'], $templateId, $title, $messageBody, $fingerprint]);
        foreach ($rows as $row) {
            $phone = smsMobile($row['mobilePhone'] ?? null);
            $consent = $row['consentStatus'] ?? null;
            if ($phone === null) {
                $reason = 'invalid_phone';
                $status = 'skipped';
            } elseif (($phoneCounts[$phone] ?? 0) > 1) {
                $reason = 'duplicate_phone';
                $status = 'skipped';
            } elseif ($consent !== 'granted') {
                $reason = $consent === 'revoked' ? 'consent_revoked' : 'consent_unknown';
                $status = 'skipped';
            } else {
                $reason = null;
                $status = 'pending';
            }
            query('INSERT INTO sms_campaign_recipients(id,campaign_id,lead_id,status,skip_reason) VALUES(?,?,?,?,?)', [uuid(), $requestId, $row['id'], $status, $reason]);
        }
        eventLog('sms.campaign.create', null, $requestId.':'.count($rows));
        $counts = smsCampaignCounts($requestId);
        if ($counts['pending'] === 0) query("UPDATE sms_campaigns SET status='completed',updated_at=UTC_TIMESTAMP(3) WHERE id=?", [$requestId]);
        return ['data' => ['id' => $requestId, 'status' => $counts['pending'] === 0 ? 'completed' : 'active'] + $counts, 'manualPhoneHandoff' => true, 'message' => 'صف آماده شد؛ هر پیام باید جداگانه در گوشی بررسی و ارسال شود.'];
    }

    if (preg_match('#^/api/sms/campaigns/([a-f0-9-]+)/recipients/([a-f0-9-]+)/draft$#D', $path, $match)) {
        smsRequireAccess();
        smsRequireCampaigns();
        check($method === 'GET', 405);
        $campaign = smsCampaign($match[1]);
        check($campaign['status'] === 'active', 409, 'صف باید فعال باشد تا پیش‌نویس بعدی باز شود.');
        $row = query("SELECT r.id recipientId,r.status recipientStatus,l.id leadId,l.full_name fullName,l.company_name companyName,l.mobile_phone mobilePhone,p.consent_status consentStatus
            FROM sms_campaign_recipients r JOIN leads l ON l.id=r.lead_id
            LEFT JOIN sms_contact_preferences p ON p.lead_id=l.id
            WHERE r.id=? AND r.campaign_id=? AND l.status='active' AND ".scopeSqlFor('l'), [$match[2], $campaign['id']])->fetch();
        check((bool) $row, 404, 'گیرنده قابل دسترسی پیدا نشد.');
        check($row['recipientStatus'] === 'pending', 409, 'این پیام دیگر در صف ارسال دستی نیست.');
        check($row['consentStatus'] === 'granted', 409, 'رضایت ثبت‌شده مخاطب دیگر فعال نیست.');
        $phone = smsMobile($row['mobilePhone'] ?? null);
        check($phone !== null, 409, 'شماره همراه معتبر نیست.');
        $text = str_replace(['{{name}}', '{{company}}'], [(string) $row['fullName'], (string) ($row['companyName'] ?? '')], (string) $campaign['messageBody']);
        return ['data' => ['recipientId' => $row['recipientId'], 'leadId' => $row['leadId'], 'name' => $row['fullName'], 'phone' => $phone, 'message' => $text], 'manualPhoneHandoff' => true, 'deliveryVerified' => false];
    }

    if (preg_match('#^/api/sms/campaigns/([a-f0-9-]+)/recipients/([a-f0-9-]+)$#D', $path, $match)) {
        smsRequireAccess();
        smsRequireCampaigns();
        check($method === 'PATCH', 405);
        $campaign = smsCampaign($match[1]);
        check($campaign['status'] === 'active', 409, 'فقط صف فعال قابل ثبت نتیجه است.');
        $status = $body['status'] ?? null;
        check(in_array($status, ['sent_reported', 'skipped'], true), 400, 'نتیجه صف نامعتبر است.');
        if ($status === 'sent_reported') check(($body['confirmedByOperator'] ?? false) === true, 400, 'ثبت ارسال فقط پس از اقدام اپراتور گوشی مجاز است.');
        $row = query("SELECT r.id,r.status,l.id leadId,p.consent_status consentStatus FROM sms_campaign_recipients r JOIN leads l ON l.id=r.lead_id
            LEFT JOIN sms_contact_preferences p ON p.lead_id=l.id
            WHERE r.id=? AND r.campaign_id=? AND l.status='active' AND ".scopeSqlFor('l'), [$match[2], $campaign['id']])->fetch();
        check((bool) $row, 404, 'گیرنده قابل دسترسی پیدا نشد.');
        if ($status === 'sent_reported') check($row['consentStatus'] === 'granted', 409, 'رضایت فعال مخاطب برای ثبت اقدام در دسترس نیست.');
        if ($row['status'] === $status) return ['data' => ['recipientId' => $row['id'], 'status' => $status] + smsCampaignCounts($campaign['id']), 'deliveryVerified' => false, 'replay' => true];
        check($row['status'] === 'pending', 409, 'نتیجه این گیرنده قبلاً ثبت شده است.');
        $changed = query('UPDATE sms_campaign_recipients SET status=?,skip_reason=?,updated_at=UTC_TIMESTAMP(3) WHERE id=? AND campaign_id=? AND status=\'pending\'', [$status, $status === 'skipped' ? 'operator_skipped' : null, $row['id'], $campaign['id']])->rowCount();
        check($changed === 1, 409, 'وضعیت گیرنده هم‌زمان تغییر کرده است؛ فهرست را تازه کنید.');
        eventLog('sms.recipient.'.$status, $row['leadId'], $campaign['id']);
        $counts = smsCampaignCounts($campaign['id']);
        if ($counts['pending'] === 0) query("UPDATE sms_campaigns SET status='completed',updated_at=UTC_TIMESTAMP(3) WHERE id=? AND status='active'", [$campaign['id']]);
        return ['data' => ['recipientId' => $row['id'], 'status' => $status] + $counts, 'deliveryVerified' => false, 'message' => $status === 'sent_reported' ? 'اقدام اپراتور ثبت شد؛ تحویل مخابراتی قابل تأیید نیست.' : 'گیرنده از صف دستی کنار گذاشته شد.'];
    }

    if (preg_match('#^/api/sms/campaigns/([^/]+)$#D', $path, $match)) {
        smsRequireAccess();
        smsRequireCampaigns();
        $campaign = smsCampaign($match[1]);
        if ($method === 'GET') {
            $rows = query("SELECT r.id recipientId,r.lead_id leadId,r.status,r.skip_reason skipReason,l.full_name fullName,l.company_name companyName
                FROM sms_campaign_recipients r JOIN leads l ON l.id=r.lead_id
                WHERE r.campaign_id=? AND l.status='active' AND ".scopeSqlFor('l')."
                ORDER BY FIELD(r.status,'pending','skipped','sent_reported'),l.full_name,r.id LIMIT 1000", [$campaign['id']])->fetchAll();
            return ['data' => ['id' => $campaign['id'], 'title' => $campaign['title'], 'status' => $campaign['status'], 'recipients' => $rows] + smsCampaignCounts($campaign['id']), 'manualPhoneHandoff' => true, 'deliveryVerified' => false];
        }
        check($method === 'PATCH', 405);
        $action = $body['action'] ?? null;
        check(in_array($action, ['pause', 'resume', 'cancel'], true), 400, 'عملیات کمپین نامعتبر است.');
        $target = ['pause' => 'paused', 'resume' => 'active', 'cancel' => 'cancelled'][$action];
        if ($action === 'pause') check($campaign['status'] === 'active', 409, 'فقط صف فعال قابل توقف است.');
        if ($action === 'resume') check($campaign['status'] === 'paused', 409, 'فقط صف متوقف‌شده قابل ادامه است.');
        if ($action === 'cancel') check(in_array($campaign['status'], ['active', 'paused'], true), 409, 'این صف قبلاً پایان یافته است.');
        query('UPDATE sms_campaigns SET status=?,updated_at=UTC_TIMESTAMP(3) WHERE id=?', [$target, $campaign['id']]);
        eventLog('sms.campaign.'.$action, null, $campaign['id']);
        return ['data' => ['id' => $campaign['id'], 'status' => $target] + smsCampaignCounts($campaign['id']), 'message' => 'وضعیت صف تغییر کرد.'];
    }
    return null;
}
