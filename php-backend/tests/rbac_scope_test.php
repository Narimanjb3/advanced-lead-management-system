<?php
declare(strict_types=1);

final class ScopeTestStatement {
    public function __construct(private array $rows) {}
    public function fetch(): array|false { return $this->rows[0] ?? false; }
    public function fetchAll(int $mode = 0): array { return $this->rows; }
}

final class ScopeTestDatabase {
    public function query(string $sql): ScopeTestStatement { return new ScopeTestStatement([['present' => 1]]); }
    public function quote(string $value): string { return "'".str_replace("'", "''", $value)."'"; }
}

$db = new ScopeTestDatabase();
$testScope = null;
function query(string $sql, array $params = []): ScopeTestStatement {
    global $testScope;
    if (str_contains($sql, 'SELECT team_id')) return new ScopeTestStatement([['team_id' => null, 'manager_id' => null, 'role_scope' => $testScope]]);
    if (str_contains($sql, 'WHERE manager_id=')) return new ScopeTestStatement(['direct-report']);
    return new ScopeTestStatement([]);
}
function check(bool $condition, int $status, string $message): void {
    if (!$condition) throw new RuntimeException($message);
}

require __DIR__.'/../src/rbac.php';
$actor = ['id' => 'manager', 'role' => 'sales_manager'];
resolveAccess($actor, []);
if ($actor['dataScope'] !== 'team' || $actor['scopeUserIds'] !== ['manager', 'direct-report']) {
    throw new RuntimeException('A manager without a team must only see their own and direct reports’ records.');
}
$testScope = 'all';
$actor = ['id' => 'manager', 'role' => 'sales_manager'];
resolveAccess($actor, []);
if ($actor['dataScope'] !== 'all') throw new RuntimeException('Explicit scope override was not preserved.');
$rights = builtInRoleCatalog([])['sales_manager']['rights'];
if (scopeSqlFor('l') !== "l.assigned_to IN ('manager')") throw new RuntimeException('Manager lead scope must remain personal.');
if (scopeSqlFor('a', 'actor_id') !== '1') throw new RuntimeException('Non-lead scope must remain unchanged.');
$actor = ['id' => 'rep', 'role' => 'sales_rep', 'dataScope' => 'all'];
if (scopeSqlFor('l') !== "l.assigned_to IN ('rep')") throw new RuntimeException('Representative lead scope must remain personal.');
$actor = ['id' => 'admin', 'role' => 'system_admin', 'dataScope' => 'all'];
if (scopeSqlFor('l') !== '1') throw new RuntimeException('Administrator scope must remain unchanged.');
echo "RBAC scope checks passed\n";
