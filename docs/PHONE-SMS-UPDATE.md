# Phone SMS and follow-up update

This update provides saved SMS templates and opens an individual draft in the user's phone messaging application. Sending requires the user to complete the action on the phone; delivery cannot be verified. Bulk automatic sending and delivery reports are not included. The lead search and follow-up filtering are also updated. Existing follow-up contact-method support requires migration 008.

## Installation

1. Confirm the existing release is compatible and retain a recoverable copy of the deployed application and database. Keep `config.local.php`, private credentials, uploads, and existing database records outside the update package.
2. In phpMyAdmin select `sazacbs_sazacrm` and confirm `SELECT DATABASE();` returns that name. Verify previous migrations through 008 and confirm the existing `users` table is compatible.
3. Import the separately supplied migration `009_sms_templates.sql`. It creates `sms_templates`; it does not delete existing tables. If the table already exists, compare `SHOW CREATE TABLE sms_templates` against the migration before proceeding: `IF NOT EXISTS` does not repair an incompatible table.
4. Extract the ZIP in `/domains/sazacrm.ir/`, merging its `public_html` and `crm-private` directories. Do not overwrite `config.local.php`, uploads, or other private data. The package contains no production configuration or SQL migration.
5. Sign in and verify access, follow-up search and filters, template creation by a permitted manager, and an individual SMS draft on a supported phone. Confirm the intended recipient and message before manually sending. Phone and browser support for draft prefilling varies.

## Rollback and diagnostics

Restore the previously deployed application files from a known good backup while preserving private configuration and data. Do not drop `sms_templates`: it may contain user-created templates. If migration execution fails, stop and retain the exact error and `SHOW CREATE TABLE` output; do not replay earlier migrations blindly. For support report the package commit, selected database, sanitized error and failing action without credentials or personal records.

## Verification limits

MariaDB 11.4.13 disposable tests covered migrations 001 through 009, a repeat of 009, and the PHP API test suites. Frontend lint, type checking and static build passed. A real phone, production host, delivery confirmation, and a full browser accessibility review were not verified by these checks.
