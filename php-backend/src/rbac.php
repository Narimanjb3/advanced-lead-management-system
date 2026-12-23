<?php
declare(strict_types=1);

// Role-Based Access Control (RBAC), Teams, Data Scoping, Safe User Deactivation/Handover, and Access Audit.
// Supports the 4 target roles (system_admin, general_manager, sales_manager, sales_rep),
// legacy alias ceo (equivalent to system_admin), and custom roles defined in custom_roles.

function rbacReady(): bool {
    static $ready = null;
    global $db;
    if ($ready === null) {
        try {
            $ready = (bool) $db->query("SHOW TABLES LIKE 'custom_roles'")->fetch()
                && (bool) $db->query("SHOW COLUMNS FROM users LIKE 'team_id'")->fetch();
        } catch (Throwable) {
            $ready = false;
        }
    }
    return $ready;
}

function builtInRoleCatalog(array $settings): array {
    $mgrImport = !empty($settings['managerCanImport']);
    $mgrSync = !empty($settings['managerCanSync']);
    $mgrExport = !empty($settings['managerCanExport']);
    $mgrArchive = !empty($settings['managerCanArchive']);
    return [
        'system_admin' => [
            'label' => 'مدیر سیستم',
            'scope' => 'all',
            'rights' => [
                'manage' => true, 'users' => true, 'roles' => true, 'teams' => true, 'audit' => true,
                'assign' => true, 'create' => true, 'edit' => true, 'archive' => true,
                'import' => true, 'sync' => true, 'export' => true, 'reports' => true,
                'personal_reports' => true, 'activities' => true, 'followups' => true,
                'sms' => true, 'sms_templates' => true, 'org_chart' => true, 'org_chart_manage' => true,
            ],
        ],
        'ceo' => [
            'label' => 'مدیرعامل',
            'scope' => 'all',
            'rights' => [
                'manage' => true, 'users' => true, 'roles' => true, 'teams' => true, 'audit' => true,
                'assign' => true, 'create' => true, 'edit' => true, 'archive' => true,
                'import' => true, 'sync' => true, 'export' => true, 'reports' => true,
                'personal_reports' => true, 'activities' => true, 'followups' => true,
                'sms' => true, 'sms_templates' => true, 'org_chart' => true, 'org_chart_manage' => true,
            ],
        ],
        'general_manager' => [
            'label' => 'مدیر کل',
            'scope' => 'all',
            'rights' => [
                'manage' => false, 'users' => false, 'roles' => false, 'teams' => true, 'audit' => true,
                'assign' => true, 'create' => true, 'edit' => true, 'archive' => true,
                'import' => true, 'sync' => true, 'export' => true, 'reports' => true,
                'personal_reports' => true, 'activities' => true, 'followups' => true,
                'sms' => true, 'sms_templates' => true, 'org_chart' => true, 'org_chart_manage' => true,
            ],
        ],
        'sales_manager' => [
            'label' => 'مدیر فروش',
            'scope' => 'team',
            'rights' => [
                'manage' => false, 'users' => false, 'roles' => false, 'teams' => false, 'audit' => false,
                'assign' => true, 'create' => true, 'edit' => true, 'archive' => $mgrArchive,
                'import' => $mgrImport, 'sync' => $mgrSync, 'export' => $mgrExport, 'reports' => true,
                'personal_reports' => true, 'activities' => true, 'followups' => true,
                'sms' => true, 'sms_templates' => true, 'org_chart' => true, 'org_chart_manage' => true,
            ],
        ],
        'sales_rep' => [
            'label' => 'کارشناس فروش',
            'scope' => 'self',
            'rights' => [
                'manage' => false, 'users' => false, 'roles' => false, 'teams' => false, 'audit' => false,
                'assign' => false, 'create' => false, 'edit' => true, 'archive' => false,
                'import' => false, 'sync' => false, 'export' => false, 'reports' => false,
                'personal_reports' => true, 'activities' => true, 'followups' => true,
                'sms' => true, 'sms_templates' => false, 'org_chart' => false, 'org_chart_manage' => false,
            ],
        ],
    ];
}

function validRoleKey(string $role): bool {
    if (in_array($role, ['system_admin', 'general_manager', 'ceo', 'sales_manager', 'sales_rep'], true)) return true;
    if (!rbacReady() || !preg_match('/^[a-z][a-z0-9_]{2,48}$/', $role)) return false;
    return (bool) query('SELECT 1 FROM custom_roles WHERE role_key=?', [$role])->fetchColumn();
}

function resolveAccess(array &$actor, array $settings): array {
    $catalog = builtInRoleCatalog($settings);
    $role = (string) ($actor['role'] ?? '');
    $scope = 'self';
    $rights = null;

    if (isset($catalog[$role])) {
        $rights = $catalog[$role]['rights'];
        $scope = $catalog[$role]['scope'];
    } elseif (rbacReady()) {
        $custom = query('SELECT data_scope, permissions_json FROM custom_roles WHERE role_key=?', [$role])->fetch();
        if ($custom) {
            $parsed = json_decode((string) $custom['permissions_json'], true);
            if (is_array($parsed)) {
                $base = $catalog['sales_rep']['rights'];
                foreach ($base as $key => $default) {
                    $base[$key] = !empty($parsed[$key]);
                }
                $rights = $base;
                $scope = in_array($custom['data_scope'], ['self', 'team', 'unit', 'all'], true) ? $custom['data_scope'] : 'self';
            }
        }
    }
    check($rights !== null, 403, 'نقش کاربری معتبر نیست.');

    $teamId = null;
    $managerId = null;
    $explicitScope = null;
    $managedTeamIds = [];
    $unitName = null;

    if (rbacReady()) {
        $meta = query('SELECT team_id, manager_id, role_scope FROM users WHERE id=?', [$actor['id']])->fetch();
        if ($meta) {
            $teamId = $meta['team_id'] ?: null;
            $managerId = $meta['manager_id'] ?: null;
            $explicitScope = $meta['role_scope'] ?: null;
        }
        $managedTeamIds = query('SELECT id FROM teams WHERE manager_user_id=?', [$actor['id']])->fetchAll(PDO::FETCH_COLUMN);
        if ($teamId) {
            $unitName = query('SELECT unit_name FROM teams WHERE id=?', [$teamId])->fetchColumn() ?: null;
        }
    }
    if ($explicitScope && in_array($explicitScope, ['self', 'team', 'unit', 'all'], true)) {
        $scope = $explicitScope;
    }

    $teamIds = array_values(array_unique(array_filter(array_merge($teamId ? [$teamId] : [], $managedTeamIds))));

    $scopeUserIds = [$actor['id']];
    if ($scope === 'team' && rbacReady()) {
        if ($teamIds) {
            $placeholders = implode(',', array_fill(0, count($teamIds), '?'));
            $members = query("SELECT id FROM users WHERE team_id IN ($placeholders) OR manager_id=?", [...$teamIds, $actor['id']])->fetchAll(PDO::FETCH_COLUMN);
            $scopeUserIds = array_values(array_unique(array_merge($scopeUserIds, $members)));
        } else {
            $direct = query('SELECT id FROM users WHERE manager_id=?', [$actor['id']])->fetchAll(PDO::FETCH_COLUMN);
            $scopeUserIds = array_values(array_unique(array_merge($scopeUserIds, $direct)));
        }
    } elseif ($scope === 'unit' && rbacReady()) {
        if ($unitName) {
            $unitTeams = query('SELECT id FROM teams WHERE unit_name=?', [$unitName])->fetchAll(PDO::FETCH_COLUMN);
            if ($unitTeams) {
                $placeholders = implode(',', array_fill(0, count($unitTeams), '?'));
                $members = query("SELECT id FROM users WHERE team_id IN ($placeholders)", $unitTeams)->fetchAll(PDO::FETCH_COLUMN);
                $scopeUserIds = array_values(array_unique(array_merge($scopeUserIds, $members)));
            }
        }
    }

    $actor['teamId'] = $teamId;
    $actor['managerId'] = $managerId;
    $actor['dataScope'] = $scope;
    $actor['teamIds'] = $teamIds;
    $actor['scopeUserIds'] = $scopeUserIds;

    return $rights;
}

function userIdsSqlCondition(string $column, array $userIds): string {
    global $db;
    if (!$userIds) return '0=1';
    $quoted = array_map(fn(string $id) => $db->quote($id), $userIds);
    return "$column IN (".implode(',', $quoted).')';
}

function scopeSqlFor(string $alias = 'l', string $column = 'assigned_to'): string {
    global $actor, $rights;
    if ($column === 'assigned_to' && in_array($actor['role'] ?? '', ['sales_manager', 'sales_rep'], true)) {
        return userIdsSqlCondition("$alias.$column", [$actor['id']]);
    }
    $scope = $actor['dataScope'] ?? ($rights['reports'] ? 'all' : 'self');
    if ($scope === 'all') return '1';
    $ids = $actor['scopeUserIds'] ?? [$actor['id']];
    return userIdsSqlCondition("$alias.$column", $ids);
}

function userInActorScope(?string $targetUserId): bool {
    global $actor;
    $scope = $actor['dataScope'] ?? 'self';
    if ($scope === 'all') return true;
    if (!$targetUserId) return false;
    return in_array($targetUserId, $actor['scopeUserIds'] ?? [$actor['id']], true);
}

function canAssignTo(?string $targetUserId): bool {
    global $rights, $actor;
    if (!$targetUserId) return !empty($rights['assign']);
    if (!empty($rights['assign'])) {
        return userInActorScope($targetUserId);
    }
    return $targetUserId === $actor['id'];
}

function logAccessAudit(?string $targetUserId, string $eventType, ?array $before, ?array $after, ?string $reason = null): void {
    global $actor;
    if (!rbacReady()) return;
    try {
        query(
            'INSERT INTO user_access_audit(id,target_user_id,actor_id,event_type,before_json,after_json,reason) VALUES(?,?,?,?,?,?,?)',
            [
                uuid(),
                $targetUserId,
                $actor['id'] ?? null,
                $eventType,
                $before !== null ? json_encode($before, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR) : null,
                $after !== null ? json_encode($after, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR) : null,
                $reason ? mb_substr(trim($reason), 0, 500) : null,
            ]
        );
    } catch (Throwable) {
        // Audit log must not break valid workflows if table is unavailable.
    }
}

function rbacDispatch(string $method, string $path, array $body): ?array {
    if ($path === '/api/org-chart') {
        check($method === 'GET', 405);
        return organizationChart();
    }
    if (preg_match('#^/api/org-chart/users/([^/]+)$#D', $path, $m)) {
        check($method === 'PATCH', 405);
        return updateOrganizationPlacement($m[1], $body);
    }
    if ($path === '/api/teams') {
        if ($method === 'GET') return listTeams();
        if (in_array($method, ['POST', 'PATCH'], true)) return saveTeam($method === 'POST', $body);
        throw new ApiFailure('متد مجاز نیست.', 405);
    }
    if (preg_match('#^/api/roles/([a-z][a-z0-9_]{2,63})/retire$#D', $path, $m)) {
        check($method === 'POST', 405);
        return retireCustomRole($m[1], $body);
    }
    if ($path === '/api/roles') {
        if ($method === 'GET') return listRoles();
        if (in_array($method, ['POST', 'PATCH'], true)) return saveCustomRole($method === 'POST', $body);
        throw new ApiFailure('متد مجاز نیست.', 405);
    }
    if ($path === '/api/access-audit' && $method === 'GET') {
        return listAccessAudit(null);
    }
    if (preg_match('#^/api/users/([^/]+)/effective-access$#D', $path, $m)) {
        check($method === 'GET', 405);
        return effectiveUserAccess($m[1]);
    }
    if (preg_match('#^/api/users/([^/]+)/deactivate$#D', $path, $m)) {
        check($method === 'POST', 405);
        return deactivateUserWithHandover($m[1], $body);
    }
    if (preg_match('#^/api/users/([^/]+)/audit$#D', $path, $m)) {
        check($method === 'GET', 405);
        return listAccessAudit($m[1]);
    }
    return null;
}

function effectiveUserAccess(string $userId): array {
    global $actor, $rights, $settings;
    check(!empty($rights['users']) || !empty($rights['manage']), 403, 'دسترسی مشاهده دسترسی مؤثر اعضا را ندارید.');
    check(validId($userId), 400, 'شناسه کاربر معتبر نیست.');
    $user = query('SELECT id,name,role,status,team_id teamId,manager_id managerId,role_scope roleScope FROM users WHERE id=?', [$userId])->fetch();
    check((bool) $user && userInActorScope($userId), 404, 'عضو قابل دسترسی پیدا نشد.');

    $effective = ['id' => (string) $user['id'], 'role' => (string) $user['role']];
    $permissions = resolveAccess($effective, $settings);
    $catalog = builtInRoleCatalog($settings);
    $source = isset($catalog[$user['role']]) ? 'built_in_role' : 'custom_role';
    $permissionRows = [];
    foreach ($permissions as $key => $granted) {
        $permissionRows[$key] = ['granted' => (bool) $granted, 'source' => $source];
    }
    return ['data' => [
        'user' => ['id' => $user['id'], 'name' => $user['name'], 'role' => $user['role'], 'status' => $user['status']],
        'scope' => [
            'effective' => $effective['dataScope'],
            'override' => $user['roleScope'] ?: null,
            'source' => $user['roleScope'] ? 'user_scope_override' : $source,
            'teamId' => $user['teamId'] ?: null,
            'managerId' => $user['managerId'] ?: null,
        ],
        'permissions' => $permissionRows,
        'leadAccessPolicy' => in_array($user['role'], ['sales_manager', 'sales_rep'], true) ? 'direct_assignment_only' : 'effective_scope',
    ]];
}

function managerChainIsAcyclic(string $userId, ?string $managerId): void {
    if ($managerId === null) return;
    $seen = [];
    $current = $managerId;
    for ($depth = 0; $current !== null && $depth < 512; $depth++) {
        check($current !== $userId, 409, 'این مدیر باعث ایجاد حلقه در چارت سازمانی می‌شود.');
        check(!isset($seen[$current]), 409, 'زنجیره مدیران موجود دارای حلقه است؛ ابتدا آن را اصلاح کنید.');
        $seen[$current] = true;
        $next = query('SELECT manager_id FROM users WHERE id=?', [$current])->fetchColumn();
        $current = is_string($next) && $next !== '' ? $next : null;
    }
    check($current === null, 409, 'زنجیره مدیران از حد مجاز طولانی‌تر است.');
}

function organizationChart(): array {
    global $actor, $rights;
    check(rbacReady(), 503, 'ساختار تیمی هنوز آماده نیست.');
    check(!empty($rights['org_chart']), 403, 'دسترسی مشاهده چارت سازمانی ندارید.');
    $where = ($actor['dataScope'] ?? 'self') === 'all' ? '1' : userIdsSqlCondition('u.id', $actor['scopeUserIds'] ?? [$actor['id']]);
    $data = query("SELECT u.id,u.name,u.role,u.status,u.manager_id managerId,u.team_id teamId,
        t.name teamName,t.unit_name unitName FROM users u LEFT JOIN teams t ON t.id=u.team_id
        WHERE $where ORDER BY t.unit_name,t.name,u.name,u.id")->fetchAll();
    return ['data' => $data];
}

function updateOrganizationPlacement(string $userId, array $body): array {
    global $actor, $rights;
    check(rbacReady(), 503, 'ساختار تیمی هنوز آماده نیست.');
    check(!empty($rights['org_chart_manage']), 403, 'دسترسی ویرایش چارت سازمانی ندارید.');
    check(validId($userId) && $userId !== $actor['id'], 400, 'شناسه کاربر برای تغییر چارت معتبر نیست.');
    check(array_key_exists('managerId', $body) && array_key_exists('teamId', $body), 400, 'مدیر و تیم باید هم‌زمان مشخص شوند.');
    $target = query('SELECT id,manager_id managerId,team_id teamId FROM users WHERE id=?', [$userId])->fetch();
    check((bool) $target && userInActorScope($userId), 404, 'عضو قابل دسترسی پیدا نشد.');
    $managerId = $body['managerId'] === '' ? null : $body['managerId'];
    $teamId = $body['teamId'] === '' ? null : $body['teamId'];
    check($managerId === null || (is_string($managerId) && validId($managerId) && $managerId !== $userId), 400, 'مدیر مستقیم نامعتبر است.');
    check($teamId === null || (is_string($teamId) && validId($teamId)), 400, 'تیم نامعتبر است.');
    if ($managerId !== null) {
        check(userInActorScope($managerId), 403, 'مدیر انتخاب‌شده خارج از محدوده دسترسی شما است.');
        check((bool) query("SELECT 1 FROM users WHERE id=? AND status='active'", [$managerId])->fetchColumn(), 400, 'مدیر مستقیم فعال نیست.');
        managerChainIsAcyclic($userId, $managerId);
    }
    if ($teamId !== null) {
        check(($actor['dataScope'] ?? 'self') === 'all' || in_array($teamId, $actor['teamIds'] ?? [], true), 403, 'تیم انتخاب‌شده خارج از محدوده دسترسی شما است.');
        check((bool) query("SELECT 1 FROM teams WHERE id=? AND status='active'", [$teamId])->fetchColumn(), 400, 'تیم فعال پیدا نشد.');
    }
    query('UPDATE users SET manager_id=?,team_id=? WHERE id=?', [$managerId, $teamId, $userId]);
    logAccessAudit($userId, 'org_chart.placement', $target, ['managerId' => $managerId, 'teamId' => $teamId]);
    return eventLog('team.edit', null, 'org-chart-placement') + ['data' => ['id' => $userId, 'managerId' => $managerId, 'teamId' => $teamId]];
}

function listTeams(): array {
    global $rights, $actor;
    check(rbacReady(), 503, 'مهاجرت ۰۰۶ برای تیم‌ها و نقش‌ها هنوز اعمال نشده است.');
    check(!empty($rights['reports']) || !empty($rights['teams']) || !empty($rights['org_chart_manage']) || !empty($rights['manage']), 403);
    $where = ($actor['dataScope'] ?? 'self') === 'all' ? '1' : (!empty($actor['teamIds']) ? userIdsSqlCondition('t.id', $actor['teamIds']) : '0=1');
    $rows = query(
        "SELECT t.id,t.name,t.unit_name unitName,t.manager_user_id managerUserId,u.name managerName,t.status,
         (SELECT COUNT(*) FROM users m WHERE m.team_id=t.id AND m.status='active') memberCount,
         (SELECT COUNT(*) FROM leads l JOIN users m ON m.id=l.assigned_to WHERE m.team_id=t.id AND l.status='active' AND ".scopeSqlFor('l').") activeLeadsCount
         FROM teams t LEFT JOIN users u ON u.id=t.manager_user_id WHERE $where ORDER BY t.name"
    )->fetchAll();
    return ['data' => $rows];
}

function saveTeam(bool $create, array $body): array {
    global $rights;
    check(rbacReady(), 503, 'مهاجرت ۰۰۶ هنوز اعمال نشده است.');
    check(!empty($rights['teams']) || !empty($rights['manage']), 403, 'دسترسی مدیریت تیم ندارید.');
    $name = trim((string) ($body['name'] ?? ''));
    check(mb_strlen($name) >= 2 && mb_strlen($name) <= 120, 400, 'نام تیم باید بین ۲ تا ۱۲۰ نویسه باشد.');
    $unit = trim((string) ($body['unitName'] ?? ''));
    $unit = $unit === '' ? null : mb_substr($unit, 0, 120);
    $managerId = $body['managerUserId'] ?? null;
    if ($managerId !== null && $managerId !== '') {
        check(is_string($managerId) && validId($managerId), 400, 'شناسه مدیر تیم نامعتبر است.');
        check((bool) query("SELECT 1 FROM users WHERE id=? AND status='active'", [$managerId])->fetchColumn(), 400, 'مدیر تیم باید کاربر فعال باشد.');
    } else {
        $managerId = null;
    }
    $status = ($body['status'] ?? 'active') === 'inactive' ? 'inactive' : 'active';
    if ($create) {
        $id = uuid();
        query('INSERT INTO teams(id,name,unit_name,manager_user_id,status) VALUES(?,?,?,?,?)', [$id, $name, $unit, $managerId, $status]);
        if ($managerId) {
            query('UPDATE users SET team_id=COALESCE(team_id, ?) WHERE id=?', [$id, $managerId]);
        }
        logAccessAudit($managerId, 'team.create', null, ['teamId' => $id, 'name' => $name, 'unitName' => $unit, 'managerUserId' => $managerId]);
        return eventLog('team.create', null, $name) + ['data' => ['id' => $id, 'name' => $name]];
    }
    $id = (string) ($body['id'] ?? '');
    check(validId($id), 400, 'شناسه تیم نامعتبر است.');
    $before = query('SELECT id,name,unit_name unitName,manager_user_id managerUserId,status FROM teams WHERE id=?', [$id])->fetch();
    check((bool) $before, 404, 'تیم یافت نشد.');
    query('UPDATE teams SET name=?,unit_name=?,manager_user_id=?,status=?,updated_at=NOW(3) WHERE id=?', [$name, $unit, $managerId, $status, $id]);
    logAccessAudit($managerId, 'team.edit', $before, ['id' => $id, 'name' => $name, 'unitName' => $unit, 'managerUserId' => $managerId, 'status' => $status]);
    return eventLog('team.edit', null, $name) + ['data' => ['id' => $id, 'name' => $name]];
}

function listRoles(): array {
    global $rights, $settings;
    check(!empty($rights['reports']) || !empty($rights['roles']) || !empty($rights['manage']), 403);
    if (!rbacReady()) {
        $out = [];
        foreach (builtInRoleCatalog($settings) as $key => $info) {
            $out[] = ['id' => $key, 'roleKey' => $key, 'label' => $info['label'], 'dataScope' => $info['scope'], 'permissions' => $info['rights'], 'isSystem' => true];
        }
        return ['data' => $out];
    }
    $rows = query('SELECT r.id,r.role_key roleKey,r.label,r.data_scope dataScope,r.permissions_json permissionsJson,r.is_system isSystem,
        (SELECT COUNT(*) FROM users u WHERE u.role=r.role_key AND u.status=\'active\') memberCount
        FROM custom_roles r ORDER BY r.is_system DESC, r.label')->fetchAll();
    foreach ($rows as &$row) {
        $row['isSystem'] = (bool) $row['isSystem'];
        $row['memberCount'] = (int) $row['memberCount'];
        $row['permissions'] = json_decode((string) $row['permissionsJson'], true, 32, JSON_THROW_ON_ERROR);
        foreach (array_keys(builtInRoleCatalog($settings)['sales_rep']['rights']) as $permission) {
            $row['permissions'][$permission] = !empty($row['permissions'][$permission]);
        }
        unset($row['permissionsJson']);
    }
    return ['data' => $rows];
}

function saveCustomRole(bool $create, array $body): array {
    global $rights, $settings, $actor;
    check(rbacReady(), 503, 'مهاجرت ۰۰۶ برای نقش‌های سفارشی هنوز اعمال نشده است.');
    check(!empty($rights['roles']) || !empty($rights['manage']), 403, 'فقط مدیر سیستم می‌تواند نقش تعریف یا ویرایش کند.');
    $roleKey = strtolower(trim((string) ($body['roleKey'] ?? '')));
    check((bool) preg_match('/^custom_[a-z0-9_]{2,40}$/', $roleKey), 400, 'کلید نقش سفارشی باید با custom_ شروع شود و فقط حروف انگلیسی کوچک/عدد/زیرخط باشد.');
    $label = trim((string) ($body['label'] ?? ''));
    check(mb_strlen($label) >= 2 && mb_strlen($label) <= 120, 400, 'عنوان نقش باید بین ۲ تا ۱۲۰ نویسه باشد.');
    $scope = (string) ($body['dataScope'] ?? 'self');
    check(in_array($scope, ['self', 'team', 'unit', 'all'], true), 400, 'محدوده داده باید self، team، unit یا all باشد.');
    $rawPerms = $body['permissions'] ?? null;
    check(is_array($rawPerms), 400, 'ماتریس مجوزها باید شیء باشد.');
    $allowedKeys = array_keys(builtInRoleCatalog($settings)['sales_rep']['rights']);
    $perms = [];
    foreach ($allowedKeys as $key) {
        $perms[$key] = !empty($rawPerms[$key]);
        check(!$perms[$key] || !empty($rights[$key]), 403, 'نقش سفارشی نمی‌تواند مجوزی فراتر از مدیر سازنده دریافت کند.');
    }
    $scopeRank = ['self' => 0, 'team' => 1, 'unit' => 2, 'all' => 3];
    check($scopeRank[$scope] <= $scopeRank[$actor['dataScope'] ?? 'self'], 403, 'محدوده نقش سفارشی نمی‌تواند از محدوده مدیر سازنده گسترده‌تر باشد.');
    $encoded = json_encode($perms, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
    if ($create) {
        $id = uuid();
        query('INSERT INTO custom_roles(id,role_key,label,data_scope,permissions_json,is_system) VALUES(?,?,?,?,?,0)', [$id, $roleKey, $label, $scope, $encoded]);
        logAccessAudit(null, 'role.create', null, ['roleKey' => $roleKey, 'label' => $label, 'dataScope' => $scope, 'permissions' => $perms]);
        return eventLog('settings.edit', null, "role:$roleKey") + ['data' => ['id' => $id, 'roleKey' => $roleKey, 'label' => $label, 'dataScope' => $scope, 'permissions' => $perms]];
    }
    $before = query('SELECT id,role_key roleKey,label,data_scope dataScope,permissions_json permissionsJson,is_system isSystem FROM custom_roles WHERE role_key=?', [$roleKey])->fetch();
    check((bool) $before, 404, 'نقش سفارشی یافت نشد.');
    check(empty($before['isSystem']), 403, 'نقش‌های سیستمی قابل ویرایش مستقیم نیستند.');
    query('UPDATE custom_roles SET label=?,data_scope=?,permissions_json=?,updated_at=NOW(3) WHERE role_key=?', [$label, $scope, $encoded, $roleKey]);
    logAccessAudit(null, 'role.edit', $before, ['roleKey' => $roleKey, 'label' => $label, 'dataScope' => $scope, 'permissions' => $perms]);
    return eventLog('settings.edit', null, "role:$roleKey") + ['data' => ['id' => $before['id'], 'roleKey' => $roleKey, 'label' => $label, 'dataScope' => $scope, 'permissions' => $perms]];
}

function retireCustomRole(string $roleKey, array $body): array {
    global $rights, $settings, $actor;
    check(rbacReady(), 503, 'مهاجرت ۰۰۶ برای نقش‌ها هنوز اعمال نشده است.');
    check(!empty($rights['roles']) || !empty($rights['manage']), 403, 'فقط مدیر دارای مجوز نقش می‌تواند نقش را بازنشسته کند.');
    $source = query('SELECT id,role_key roleKey,label,data_scope dataScope,permissions_json permissionsJson,is_system isSystem FROM custom_roles WHERE role_key=?', [$roleKey])->fetch();
    check((bool) $source, 404, 'نقش سفارشی پیدا نشد.');
    check(empty($source['isSystem']), 403, 'نقش سیستمی قابل بازنشسته‌کردن نیست.');
    $replacementKey = strtolower(trim((string) ($body['replacementRoleKey'] ?? '')));
    check($replacementKey !== '' && $replacementKey !== $roleKey, 400, 'یک نقش جایگزین متفاوت انتخاب کنید.');
    $reason = trim((string) ($body['reason'] ?? ''));
    check(mb_strlen($reason) >= 4 && mb_strlen($reason) <= 500, 400, 'علت بازنشستگی باید بین ۴ تا ۵۰۰ نویسه باشد.');

    $catalog = builtInRoleCatalog($settings);
    if (isset($catalog[$replacementKey])) {
        $replacement = ['roleKey' => $replacementKey, 'label' => $catalog[$replacementKey]['label'], 'dataScope' => $catalog[$replacementKey]['scope'], 'permissions' => $catalog[$replacementKey]['rights']];
    } else {
        $replacementRow = query('SELECT role_key roleKey,label,data_scope dataScope,permissions_json permissionsJson FROM custom_roles WHERE role_key=?', [$replacementKey])->fetch();
        check((bool) $replacementRow, 400, 'نقش جایگزین معتبر نیست.');
        $replacement = $replacementRow;
        $replacement['permissions'] = json_decode((string) $replacementRow['permissionsJson'], true, 32, JSON_THROW_ON_ERROR);
    }
    $sourcePermissions = json_decode((string) $source['permissionsJson'], true, 32, JSON_THROW_ON_ERROR);
    $permissionKeys = array_keys($catalog['sales_rep']['rights']);
    foreach ($permissionKeys as $permission) {
        check(empty($replacement['permissions'][$permission]) || !empty($sourcePermissions[$permission]), 409, 'نقش جایگزین مجوزهای بیشتری از نقش فعلی دارد.');
    }
    $scopeRank = ['self' => 0, 'team' => 1, 'unit' => 2, 'all' => 3];
    check(isset($scopeRank[$source['dataScope']], $scopeRank[$replacement['dataScope']]) && $scopeRank[$replacement['dataScope']] <= $scopeRank[$source['dataScope']], 409, 'محدوده پایه نقش جایگزین از نقش فعلی گسترده‌تر است.');

    $members = query('SELECT id,role_scope roleScope FROM users WHERE role=? AND status=\'active\' ORDER BY id', [$roleKey])->fetchAll();
    foreach ($members as $member) check(userInActorScope((string) $member['id']), 403, 'همه اعضای این نقش در محدوده دسترسی شما نیستند.');
    $moved = 0;
    foreach ($members as $member) {
        $oldScope = in_array($member['roleScope'], ['self', 'team', 'unit', 'all'], true) ? $member['roleScope'] : (string) $source['dataScope'];
        $newScope = $scopeRank[$oldScope] <= $scopeRank[$replacement['dataScope']] ? $oldScope : $replacement['dataScope'];
        $storedScope = $newScope === $replacement['dataScope'] ? null : $newScope;
        query('UPDATE users SET role=?,role_scope=? WHERE id=?', [$replacementKey, $storedScope, $member['id']]);
        query('DELETE FROM auth_sessions WHERE user_id=?', [$member['id']]);
        logAccessAudit((string) $member['id'], 'user.role_reassigned', ['roleKey' => $roleKey, 'dataScope' => $oldScope], ['roleKey' => $replacementKey, 'dataScope' => $newScope], $reason);
        $moved++;
    }
    query('DELETE FROM custom_roles WHERE role_key=? AND is_system=0', [$roleKey]);
    logAccessAudit(null, 'role.retire', ['roleKey' => $roleKey, 'label' => $source['label'], 'dataScope' => $source['dataScope'], 'permissions' => $sourcePermissions], ['replacementRoleKey' => $replacementKey, 'movedMembers' => $moved], $reason);
    eventLog('settings.edit', null, "role-retire:$roleKey:$replacementKey members=$moved");
    return ['ok' => true, 'data' => ['roleKey' => $roleKey, 'replacementRoleKey' => $replacementKey, 'movedMembers' => $moved, 'sessionsRevoked' => $moved]];
}

function deactivateUserWithHandover(string $targetId, array $body): array {
    global $rights, $actor;
    check(!empty($rights['users']) || !empty($rights['manage']), 403, 'دسترسی غیرفعال‌سازی کاربر ندارید.');
    check(validId($targetId), 400, 'شناسه کاربر نامعتبر است.');
    check($targetId !== $actor['id'], 400, 'امکان غیرفعال‌سازی حساب کاربری فعلی وجود ندارد.');

    $target = query('SELECT id,name,email,role,status FROM users WHERE id=?', [$targetId])->fetch();
    check((bool) $target, 404, 'کاربر یافت نشد.');

    $transferTo = $body['transferTo'] ?? null;
    $reason = trim((string) ($body['reason'] ?? 'انتقال امن هنگام غیرفعال‌سازی کاربر'));
    if ($transferTo !== null && $transferTo !== '') {
        check(is_string($transferTo) && validId($transferTo), 400, 'شناسه کاربر مقصد برای انتقال پرونده‌ها معتبر نیست.');
        check($transferTo !== $targetId, 400, 'کاربر مقصد نمی‌تواند خود کاربر غیرفعال‌شده باشد.');
        $dest = query("SELECT id,name,team_id FROM users WHERE id=? AND status='active'", [$transferTo])->fetch();
        check((bool) $dest, 400, 'کاربر مقصد باید فعال باشد.');
    } else {
        $transferTo = null;
        $dest = null;
    }

    $activeLeads = query("SELECT id FROM leads WHERE assigned_to=? AND status!='archived'", [$targetId])->fetchAll(PDO::FETCH_COLUMN);
    if ($activeLeads && $transferTo === null && empty($body['allowUnassigned'])) {
        throw new ApiFailure('این کاربر پرونده فعال دارد. برای انتقال امن، شناسه کاربر مقصد (transferTo) را مشخص کنید یا allowUnassigned=true بدهید.', 409);
    }

    query("UPDATE users SET status='inactive' WHERE id=?", [$targetId]);
    query('DELETE FROM auth_sessions WHERE user_id=?', [$targetId]);

    $transferredLeads = 0;
    foreach ($activeLeads as $leadId) {
        query('UPDATE leads SET assigned_to=?,updated_at=NOW(3) WHERE id=?', [$transferTo, $leadId]);
        if (function_exists('caseTableReady') && caseTableReady('lead_assignment_history')) {
            query('INSERT INTO lead_assignment_history(id,lead_id,actor_id,from_user_id,to_user_id,reason) VALUES(?,?,?,?,?,?)',
                [uuid(), $leadId, $actor['id'], $targetId, $transferTo, mb_substr($reason, 0, 500)]);
        }
        $transferredLeads++;
    }

    $transferredFollowups = 0;
    if (function_exists('caseTableReady') && caseTableReady('followups')) {
        $openFollowups = query("SELECT id FROM followups WHERE owner_id=? AND status='scheduled'", [$targetId])->fetchAll(PDO::FETCH_COLUMN);
        foreach ($openFollowups as $fupId) {
            query('UPDATE followups SET owner_id=?,team_id=?,updated_at=NOW(3) WHERE id=?', [$transferTo, $dest['team_id'] ?? null, $fupId]);
            if (caseTableReady('followup_history')) {
                query('INSERT INTO followup_history(id,followup_id,actor_id,event_type,from_owner_id,to_owner_id,reason) VALUES(?,?,?,?,?,?,?)',
                    [uuid(), $fupId, $actor['id'], 'handover', $targetId, $transferTo, mb_substr($reason, 0, 500)]);
            }
            $transferredFollowups++;
        }
    }

    logAccessAudit($targetId, 'user.deactivate_handover', $target, [
        'status' => 'inactive',
        'transferTo' => $transferTo,
        'transferredLeads' => $transferredLeads,
        'transferredFollowups' => $transferredFollowups,
    ], $reason);
    eventLog('team.edit', null, "deactivate:$targetId leads=$transferredLeads followups=$transferredFollowups");

    return [
        'ok' => true,
        'message' => 'کاربر غیرفعال و انتقال سوابق انجام شد.',
        'userId' => $targetId,
        'transferTo' => $transferTo,
        'transferredLeads' => $transferredLeads,
        'transferredFollowups' => $transferredFollowups,
    ];
}

function listAccessAudit(?string $targetUserId): array {
    global $rights;
    check(rbacReady(), 503, 'مهاجرت ۰۰۶ برای ممیزی دسترسی اعمال نشده است.');
    check(!empty($rights['audit']) || !empty($rights['manage']), 403, 'دسترسی مشاهده ممیزی دسترسی ندارید.');
    $where = '1';
    $args = [];
    if ($targetUserId !== null) {
        check(validId($targetUserId), 400);
        $where = 'a.target_user_id=?';
        $args[] = $targetUserId;
    }
    $rows = query(
        "SELECT a.id,a.target_user_id targetUserId,tu.name targetUserName,a.actor_id actorId,au.name actorName,
         a.event_type eventType,a.before_json beforeJson,a.after_json afterJson,a.reason,
         CONCAT(REPLACE(a.created_at,' ','T'),'Z') createdAt
         FROM user_access_audit a
         LEFT JOIN users tu ON tu.id=a.target_user_id
         LEFT JOIN users au ON au.id=a.actor_id
         WHERE $where ORDER BY a.created_at DESC, a.id DESC LIMIT 100",
        $args
    )->fetchAll();
    foreach ($rows as &$row) {
        $row['before'] = $row['beforeJson'] ? json_decode((string) $row['beforeJson'], true) : null;
        $row['after'] = $row['afterJson'] ? json_decode((string) $row['afterJson'], true) : null;
        unset($row['beforeJson'], $row['afterJson']);
    }
    return ['data' => $rows];
}
