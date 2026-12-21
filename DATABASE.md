# مدل داده، سازگاری MariaDB 11.4 و مهاجرت‌ها (DATABASE)

همه شناسه‌ها در کل پایگاه داده `CHAR(36) CHARACTER SET ascii COLLATE ascii_bin` (UUID v4 تولیدشده در PHP) و موتور
همه جداول `InnoDB` با `utf8mb4` / `utf8mb4_unicode_ci` است. تمام زمان‌های سیستم به UTC (`DATETIME(3)` با
`SET time_zone = '+00:00'`) ذخیره می‌شوند و تاریخ‌های کسب‌وکار شمسی `YYYY/MM/DD` هستند.

---

## ۱. فهرست مهاجرت‌ها به ترتیب اجرا (فقط اجرای دستی، پس از پشتیبان)

| شماره | فایل | پیش‌نیاز | خلاصه تغییرات | بازگشت (Rollback) |
|---|---|---|---|---|
| `001` | `php-backend/migrations/001_initial.sql` | — | جداول پایه (`users`, `leads`, `followup_logs`, `lead_comments`, `crm_settings`, `crm_activity`, `import_logs`, `transaction_locks`) | فقط روی دیتابیس خالی آزمایشی |
| `002` | `002_authentication.sql` | `001` | `user_credentials`, `auth_sessions` | `DROP TABLE auth_sessions, user_credentials;` |
| `003` | `003_access.sql` | `001` | `login_limits` + کلیدهای یکتای `leads.tracking_key`, `leads.mobile_key` | بررسی تکراری پیش از اجرا؛ حذف ستون‌ها و جدول |
| `004` | `004_password_reset.sql` | `001, 002` | `password_resets` | `DROP TABLE password_resets;` |
| `005` | `005_case_management.sql` | `001..004` | `leads.{tags,custom_fields,last_activity_at}` + `lead_stage_events`, `lead_assignment_history`, `lead_attachments`, `saved_views`, `bulk_operations`, `bulk_operation_items` | دستورهای `DROP TABLE` و `ALTER TABLE DROP COLUMN` در سرآیند فایل |
| `006` | `006_rbac_activities_followups.sql` *(جدید)* | `001..005` | `teams`, `custom_roles` (با seed نقش‌های سیستمی)، `users.{team_id,manager_id,role_scope}`، `user_access_audit`، `user_activities`، `daily_reports`، `followups`، `followup_history`، `excel_import_batches` | دستورهای دقیق پایین |

---

## ۲. جزئیات مهاجرت `006_rbac_activities_followups.sql`

### بررسی پیش از اجرا روی داده موجود
```sql
SELECT role, COUNT(*) FROM users GROUP BY role;
SELECT COUNT(*) FROM users WHERE status = 'active';
```
نقش‌های موجود (`ceo`, `sales_manager`, `sales_rep`) در `custom_roles` هم‌زمان با `system_admin` و `general_manager`
درج می‌شوند و هیچ داده موجودی تغییر نمی‌کند.

### روابط کلیدی جداول جدید
```text
teams(manager_user_id) ──> users(id) [SET NULL]
users(team_id)         ──> teams(id) [SET NULL]
users(manager_id)      ──> users(id) [SET NULL]
user_access_audit      ──> users(target_user_id, actor_id) [SET NULL]
user_activities        ──> leads(id) [CASCADE], users(actor,assignee) [SET NULL], teams(id) [SET NULL]
daily_reports          ──> users(id) [CASCADE], teams(id) [SET NULL]  | UNIQUE(user_id, report_date)
followups              ──> leads(id) [CASCADE], users(owner,created_by) [SET NULL], teams(id) [SET NULL] | UNIQUE(dedupe_key)
followup_history       ──> followups(id) [CASCADE], users(actor,from,to) [SET NULL]
excel_import_batches   ──> users(actor_id) [SET NULL] | UNIQUE(request_key)
```

### دستور بازگشت کامل (Rollback) مهاجرت `006`
> **هشدار:** DDL در MariaDB تراکنش را ضمنی commit می‌کند؛ پیش از اجرا حتماً با `mariadb-dump` پشتیبان بگیرید.
```sql
DROP TABLE IF EXISTS excel_import_batches;
DROP TABLE IF EXISTS followup_history;
DROP TABLE IF EXISTS followups;
DROP TABLE IF EXISTS daily_reports;
DROP TABLE IF EXISTS user_activities;
DROP TABLE IF EXISTS user_access_audit;
ALTER TABLE users DROP FOREIGN KEY fk_users_team, DROP FOREIGN KEY fk_users_manager;
ALTER TABLE users DROP COLUMN role_scope, DROP COLUMN manager_id, DROP COLUMN team_id;
DROP TABLE IF EXISTS custom_roles;
DROP TABLE IF EXISTS teams;
```

---

## ۳. سازگاری با MariaDB 11.4 و کارایی روی هاست اشتراکی

- **آزمون‌شده روی:** MariaDB **10.11.19** (محیط آزمایشی؛ نسخه ۱۱.۴ در این sandbox در دسترس نبود و باید پیش از استقرار روی استیج MariaDB 11.4 آزمون شود).
- **بدون وابستگی به PostgreSQL:** بدون `pg_advisory_*`، بدون `RETURNING`، بدون `FILTER (WHERE ...)`، بدون `ilike`.
- **ایندکس‌های کلیدی برای داده زیاد روی هاست اشتراکی:**
  - `idx_followups_owner_due (owner_id, status, due_date)` و `idx_followups_team_due (team_id, status, due_date)` برای کارتابل امروز/معوق بدون اسکن کامل جدول.
  - `idx_activities_lead (lead_id, occurred_at)` و `idx_activities_actor (actor_id, occurred_at)` برای گزارش فردی و تایم‌لاین پرونده.
  - `uq_followups_dedupe (dedupe_key)` برای جلوگیری O(1) از ثبت پیگیری تکراری در اکسل.
  - `uq_daily_report_user_day (user_id, report_date)` برای یکتایی گزارش روزانه هر شخص.
- **حفظ سیاست حذف نرم:** هیچ پرونده‌ای در جریان عادی حذف فیزیکی نمی‌شود (`status='archived'`).
- **نسخه Next.js/PostgreSQL:** `src/db/schema.ts` تغییر نکرده است و مرجع مدل داده عملیاتی `php-backend/migrations/` است.
