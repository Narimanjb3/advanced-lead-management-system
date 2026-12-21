<?php
declare(strict_types=1);

function scopeSql(): string { return '1=1'; }
function today(): string { return '1405/09/30'; }
class ApiFailure extends Exception {}
require __DIR__.'/../src/read.php';

foreach (['all', 'none', 'today', 'overdue', 'upcoming'] as $queue) {
    [$where, $args] = conditions(['queue' => $queue]);
    if (!str_contains($where, "l.status='active'")) throw new RuntimeException('Missing active-lead scope');
    if (count($args) !== (in_array($queue, ['today', 'overdue', 'upcoming'], true) ? 1 : 0)) throw new RuntimeException('Unexpected queue arguments');
}
try {
    conditions(['queue' => 'invalid']);
    throw new RuntimeException('Invalid queue accepted');
} catch (ApiFailure $exception) {
    if ($exception->getCode() !== 400) throw $exception;
}
echo "Follow-up queue checks passed\n";
