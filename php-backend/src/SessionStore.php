<?php
declare(strict_types=1);

namespace SazaCrm;

use PDO;
use RuntimeException;

final class SessionStore
{
    public function __construct(private PDO $connection)
    {
    }

    public function create(string $userId, int $lifetimeSeconds = 28800): array
    {
        if ($lifetimeSeconds < 60 || $lifetimeSeconds > 28800) {
            throw new RuntimeException('Invalid session lifetime.');
        }
        $token = bin2hex(random_bytes(32));
        $csrf = bin2hex(random_bytes(32));
        $statement = $this->connection->prepare(
            'INSERT INTO auth_sessions (token_hash, csrf_hash, user_id, expires_at) VALUES (?, ?, ?, DATE_ADD(UTC_TIMESTAMP(3), INTERVAL ? SECOND))'
        );
        $statement->execute([hash('sha256', $token, true), hash('sha256', $csrf, true), $userId, $lifetimeSeconds]);
        return ['token' => $token, 'csrf' => $csrf];
    }

    public function find(string $token): ?array
    {
        if (!self::validToken($token)) {
            return null;
        }
        $statement = $this->connection->prepare(
            "SELECT users.id, users.name, users.email, users.role, auth_sessions.csrf_hash FROM auth_sessions JOIN users ON users.id = auth_sessions.user_id WHERE auth_sessions.token_hash = ? AND auth_sessions.expires_at > UTC_TIMESTAMP(3) AND users.status = 'active'"
        );
        $statement->execute([hash('sha256', $token, true)]);
        $session = $statement->fetch();
        return $session === false ? null : $session;
    }

    public function verifyCsrf(array $session, string $csrf): bool
    {
        return self::validToken($csrf)
            && isset($session['csrf_hash'])
            && is_string($session['csrf_hash'])
            && hash_equals($session['csrf_hash'], hash('sha256', $csrf, true));
    }

    public function revoke(string $token): void
    {
        if (!self::validToken($token)) {
            return;
        }
        $statement = $this->connection->prepare('DELETE FROM auth_sessions WHERE token_hash = ?');
        $statement->execute([hash('sha256', $token, true)]);
    }

    private static function validToken(string $token): bool
    {
        return preg_match('/\\A[0-9a-f]{64}\\z/D', $token) === 1;
    }
}
