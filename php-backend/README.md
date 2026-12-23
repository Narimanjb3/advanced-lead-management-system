# PHP and MariaDB transition

## Current experimental implementation

The PHP API now includes experimental session authentication, authorization, CRM operations and spreadsheet import handling. The notes below describe the earlier baseline and are retained as historical context; statements that these components are absent no longer describe the current source. This implementation remains a prerelease: endpoint parity, security, hosting compatibility and recovery must be reviewed and tested before real customer use.

For an isolated MariaDB 11.4 test database, apply migrations `001` through `010` in order and run `node --test php-backend/tests/stage4_suite.mjs` from the repository root with `SAZACRM_TEST_DB_NAME` set to that disposable database. The suite modifies its configured test database and must never target production. The reviewed run on December 23, 2026 passed 8 of 8 scenarios against MariaDB 11.4.13. This is integration evidence for the tested paths, not production approval. Create deployment artifacts only from a published, reviewed commit. Configuration and administrator credentials must remain private and outside the web root. The hosted schema has been initialized separately; no customer data has been imported.

The stage-four suite covers role permission ceilings, sales access boundaries, bulk lead operations, advanced-filter allowlisting, follow-up methods, reports, Excel compatibility, organization-chart cycle checks, SMS templates, consent and phone handoff campaigns. These checks do not replace an independent security review, complete UI/API parity testing, host compatibility testing, visual browser review, or a tested backup and recovery plan. Do not activate an existing host archive unless its contents have been verified against the exact published release.

## Earlier baseline assessment

This directory is an incomplete implementation and must not be deployed as a working CRM. The existing Next.js application still uses PostgreSQL. No customer data or production database has been migrated.

`migrations/001_initial.sql` is an initial MariaDB 11.4 schema derived from the current data model. It has not been approved for production import. IDs must be supplied by the application. Tracking and phone normalization indexes, concurrency behavior, existing data migration, and the complete API remain to be implemented and verified. SQL DDL may implicitly commit in MariaDB; back up and rehearse any future migration on a disposable database before applying it. phpMyAdmin is an administrative client, not the application's database driver.

`public/index.php` exposes only an experimental database connectivity check at `/api/health`; all other paths return 503. It does not provide authentication or CRM functionality. Configure the absolute path of a private PHP configuration file with `SAZACRM_CONFIG_PATH`, keeping that file and the entire `src` and `migrations` directories outside the web document root. The example contains placeholders only. Before real deployment, implement secure authentication, authorization, CSRF protection, rate limiting, secure sessions, API parity, error handling, and a host-specific routing and installation plan.

For disposable MariaDB 11.4 validation, apply the initial migration to an empty test database and run `tests/schema.sql` on it. The schema test inserts and deletes synthetic records and must never be run against a real database. `tests/pdo.php` checks PDO, rollback and transaction lock contention against an isolated test database using the synthetic credentials in that file. Set `SAZACRM_TEST_PORT` to its local port. Test credentials are never used for production.

The transaction lock helper uses an InnoDB row lock within an existing transaction and releases it on commit or rollback. The endpoints that need it are not implemented yet; they must all use the same lock and follow a consistent acquisition order.

`migrations/002_authentication.sql` and `src/SessionStore.php` are experimental session primitives, not a login system. They do not implement password verification, login throttling, cookies, origin validation, authorization or any public authentication endpoints. Apply both migrations only to a disposable database and run `tests/session.php` with `SAZACRM_TEST_PORT` set to its port. Do not expose the application to real users until the missing pieces and CRM APIs have been implemented and reviewed.

The React interface can be exported experimentally with `SAZACRM_STATIC_EXPORT=1 npm run build` (set the environment variable using your shell's syntax). This skips the Next.js API route files and creates `out/`; it does not create a functioning PHP-backed application. The exported interface still depends on the unimplemented API endpoints.
