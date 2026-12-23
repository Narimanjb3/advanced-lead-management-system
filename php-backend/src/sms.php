<?php
declare(strict_types=1);

function smsDispatch(string $method, string $path, array $body): ?array {
    global $actor, $rights;
    if ($path !== '/api/sms/templates') return null;
    check(caseTableReady('sms_templates'), 503, 'برای استفاده از قالب‌ها مهاجرت ۰۰۹ را اجرا کنید.');
    if ($method === 'GET') {
        $filter = !empty($rights['manage']) ? '' : ' WHERE active=1';
        $rows = query('SELECT id,title,body,active,updated_at updatedAt FROM sms_templates'.$filter.' ORDER BY title,id LIMIT 500')->fetchAll();
        return ['data' => $rows, 'providerAvailable' => false];
    }
    check(!empty($rights['manage']), 403);
    check(in_array($method, ['POST', 'PATCH'], true), 405);
    $title = $body['title'] ?? null;
    $text = $body['body'] ?? null;
    $active = $body['active'] ?? true;
    check(is_string($title) && is_string($text) && is_bool($active));
    $title = trim($title);
    $text = trim($text);
    check($title !== '' && mb_strlen($title) <= 150 && $text !== '' && mb_strlen($text) <= 2000);
    preg_match_all('/\{\{([^{}]+)\}\}/u', $text, $matches);
    foreach ($matches[1] as $variable) check(in_array($variable, ['name', 'company'], true), 400, 'متغیر قالب مجاز نیست.');
    $remaining = preg_replace('/\{\{(?:name|company)\}\}/u', '', $text);
    check(!str_contains($remaining, '{{') && !str_contains($remaining, '}}'), 400, 'ساختار متغیر قالب معتبر نیست.');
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
        check((bool) query('SELECT 1 FROM sms_templates WHERE id=?', [$id])->fetchColumn(), 404);
        query('UPDATE sms_templates SET title=?,body=?,active=? WHERE id=?', [$title, $text, $active ? 1 : 0, $id]);
        eventLog('settings.edit', null, 'sms-template-edit:'.$id);
    }
    return ['data' => ['id' => $id], 'message' => 'قالب ذخیره شد.'];
}
