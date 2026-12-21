<?php
declare(strict_types=1);

function createInvitation(array $body): array {
    global $actor, $rights;
    check(!empty($rights['manage']) && in_array($actor['role'], ['ceo', 'system_admin'], true), 403);
    $role = $body['role'] ?? '';
    check(is_string($role) && in_array($role, ['system_admin', 'general_manager', 'sales_manager', 'sales_rep'], true), 400, 'نقش انتخاب‌شده معتبر نیست.');
    $token = bin2hex(random_bytes(32));
    query('INSERT INTO user_invitations(token_hash,role,created_by,expires_at) VALUES(?,?,?,DATE_ADD(UTC_TIMESTAMP(3), INTERVAL 48 HOUR))', [hash('sha256', $token, true), $role, $actor['id']]);
    logAccessAudit(null, 'invitation.create', null, ['role' => $role], null);
    return ['token' => $token, 'expiresInHours' => 48];
}

function acceptInvitation(array $body): array {
    $token = $body['token'] ?? '';
    $name = trim(is_string($body['name'] ?? null) ? $body['name'] : '');
    $email = strtolower(trim(is_string($body['email'] ?? null) ? $body['email'] : ''));
    $phone = trim(is_string($body['phone'] ?? null) ? $body['phone'] : '');
    $password = $body['password'] ?? null;
    check(is_string($token) && preg_match('/\A[0-9a-f]{64}\z/D', $token) === 1, 400, 'لینک دعوت نامعتبر است.');
    check($name !== '' && mb_strlen($name) <= 200 && strlen($email) <= 320 && filter_var($email, FILTER_VALIDATE_EMAIL) !== false && $phone !== '' && mb_strlen($phone) <= 40 && is_string($password), 400, 'اطلاعات ثبت‌نام معتبر نیست.');
    $hash = hash('sha256', $token, true);
    $invitation = query('SELECT role FROM user_invitations WHERE token_hash=? AND used_at IS NULL AND expires_at>UTC_TIMESTAMP(3) FOR UPDATE', [$hash])->fetch();
    check((bool)$invitation, 400, 'لینک دعوت نامعتبر، مصرف‌شده یا منقضی است.');
    check(in_array($invitation['role'], ['system_admin', 'general_manager', 'sales_manager', 'sales_rep'], true), 400);
    $id = uuid();
    query("INSERT INTO users(id,name,email,phone,role,status) VALUES(?,?,?,?,?,'active')", [$id, $name, $email, $phone, $invitation['role']]);
    credentials($id, $password);
    query('UPDATE user_invitations SET used_at=UTC_TIMESTAMP(3) WHERE token_hash=?', [$hash]);
    return ['ok' => true, 'message' => 'حساب ساخته شد؛ اکنون وارد شوید.'];
}
