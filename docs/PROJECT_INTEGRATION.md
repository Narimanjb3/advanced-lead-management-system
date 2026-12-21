# Project integration and deployment readiness

## Source of truth

The repository `Narimanjb3/advanced-lead-management-system` on `main` is the current source of truth. On 2026-12-21 the supplied `advanced-lead-management-system.zip` was compared byte-for-byte with commit `95aced9bba352e64d456017dd9e4658cff41e3ff`. Of its 42 files, 39 matched; `package.json` and `README.md` differed, and `drizzle.config.json` appeared only in the ZIP. The repository additionally contained `.env.example`, `.gitignore`, `drizzle.config.ts`, `next-env.d.ts`, and `package-lock.json`. Preserve the repository's configuration and review changes individually; do not replace the repository wholesale with the ZIP.

## Tool inventory

- GitDesk repository ID: `42d07830-feff-44e2-a89c-0ee4ab3ec31d`. Its staged workspace and the GitHub branch are separate states; inspect unsaved edits before synchronizing.
- ReactForge project ID: `34`. Its imported sources came from the ZIP, not a verified live synchronization with GitHub. Its inferred model and any PHP/MySQL conversion require review against the repository.
- Graph Memar project ID: `1`. Its eight nodes and eight edges describe selected ZIP source relationships, not a full dependency graph or automatic integration. Reconcile them against the intended GitHub commit after code changes.
- Mohajer project ID: `prj_qbyetgjg2m`. This is an empty workspace for planning spreadsheet improvements, not an integrated module or imported customer data.
- Raha provides local diagnostics and an isolated smoke test. Its current connector does not control a live Raha session, connect to the project's database, deploy, or perform backups.
- CyclePHP currently provides static PHP and MySQL/MariaDB schema analysis. Its connector does not access a live project, execute SQL, or deploy.

Local project identifiers are installation-specific. Never treat these records, matching names, or successful health checks as proof that project data is synchronized between applications.

## Baseline verification

At commit `95aced9bba352e64d456017dd9e4658cff41e3ff`, `npm ci`, `npm run typecheck`, and `npm run lint` completed successfully. `npm run build` completed with a process-local placeholder `DATABASE_URL`; this verifies the build only and does not verify a database connection, migrations, or production behavior. No live database or hosting environment was configured for this review.

## Spreadsheet compatibility

Preserve the existing spreadsheet import and export contracts, UI, permission behavior and data. The ZIP implementation supports XLS, XLSX and CSV and has a 40 MiB input limit. Before integrating Mohajer, compare the current repository's column names, identifier mapping, previews, validation, error reporting and export behavior; test with disposable data. A Mohajer design or generated file does not establish integration or behavioral equivalence.

## Production gate

This repository currently implements a Next.js application backed by PostgreSQL and Drizzle. It is not a verified PHP/MySQL application. Its README describes demo-only authentication; do not expose it publicly or use real customer data until server-side authentication, authorization and security review are complete.

For a future PHP/MySQL deployment, first inventory all existing functionality and interfaces, create a reviewed migration plan with versioned changes, and test conversion, data preservation, backup, restoration and rollback against disposable environments. Specify the actual host, database engine and versions before generating deployment instructions. Do not run generated SQL against a live database automatically or store credentials in the repository.

Before publication or deployment, verify the target commit, branch, tests, configuration and release notes. Record remaining gaps and the actual results of each check. A static analysis, inferred graph, staged file or queued job is not proof of a successful release or deployment.
