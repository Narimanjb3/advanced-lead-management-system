# MariaDB migration assessment

Historical assessment: the repository now also contains an experimental PHP/MariaDB API and static frontend packaging. The remaining compatibility and security checks below are not all complete; refer to `php-backend/README.md` for current status. The hosted database schema has been initialized but application configuration and live verification are outstanding.

Status: assessment only. The application remains PostgreSQL-based; do not run its current schema or `db:push` against MariaDB.

On 2026-12-21, a disposable, network-isolated MariaDB 11.4.13 container confirmed that `pg_advisory_xact_lock` is unavailable and PostgreSQL's `count(*) FILTER (WHERE ...)` syntax is rejected. These are real runtime incompatibilities, not just configuration differences. The container used temporary storage and no production credentials.

The shared-hosting control panel reports MariaDB 11.4.13 and `localhost` as its database hostname. On 2026-12-21, database `sazacbs_sazacrm` was verified as empty, using `utf8mb4` and `utf8mb4_unicode_ci`; the database user `sazacbs_sazacrm` was shown with full access. These observations do not establish remote connectivity, application compatibility, or authorization to import a particular migration. Never commit credentials.

## Compatibility work

- Replace the PostgreSQL driver and Drizzle PostgreSQL dialect in `src/db/index.ts`, `src/db/schema.ts`, and `drizzle.config.ts`; choose and test MariaDB-compatible column types, UUID generation, defaults, foreign keys, indexes, JSON, Unicode collation, and timestamp behavior.
- Replace PostgreSQL-specific `RETURNING`, conflict handling, filtered aggregates, casts, case-insensitive matching, null ordering and JSON recordset updates in the API routes and `src/lib/server-crm.ts`. Preserve transaction isolation, concurrency protection and error handling; PostgreSQL advisory transaction locks cannot simply be removed.
- Preserve tracking-code and phone normalization for Persian and Arabic numerals. Rework and test the functional identity indexes and queries against actual MariaDB 11.4 behavior, including duplicate detection and performance.
- Replace demo seeding's PostgreSQL lock and insert-returning behavior. Prevent automatic demo data from entering a production database.
- Produce reviewed, versioned migrations with a documented rollback and a tested backup/restore procedure. Do not apply to the hosted database before compatibility and data-preservation tests on a disposable MariaDB instance.
- Test CRUD, permissions, concurrent writes, follow-ups, UUID handling, search, statistics, Excel/CSV import and export, Persian text, and existing UI behavior. Test migration and restoration from representative disposable data.

The application is Next.js, not PHP. Database compatibility alone does not establish that the hosting plan supports the required Node.js runtime, process management, and reverse proxy. Confirm hosting capabilities before selecting a deployment approach. Demo authentication must be replaced and security reviewed before exposing real customer data.

The current workspace endpoint permits selecting an active profile by its ID, and `getActor` falls back to a CEO profile when a valid profile cookie is absent. This is demo behavior, not authentication: implement authenticated sessions and server-side authorization before publishing an internet-accessible deployment. Avoid automatically initializing sample data on a production database.

## Integration limitations

The currently registered CyclePHP bridge performs static PHP and MySQL/MariaDB schema analysis only. The Raha bridge reports no authenticated live session, database execution, or deployment adapter. Graph Memar authentication is verified; project `advanced-lead-management-system` is available under project ID 1, but its graph must be checked against the current source before relying on it. A healthy local service does not establish access to the hosted database.
