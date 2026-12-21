# فهرست تغییرات (CHANGELOG)

مبنای مخزن: `Narimanjb3/advanced-lead-management-system` (شاخه `main`، commit `aacdc3dc73b488bd519f1014d89955d8080ea0a8`).

## مرحله چهارم — کاربران/نقش‌ها/تیم‌ها، فعالیت فردی، پیگیری ساختاری، گزارش مدیریتی و اکسل یکپارچه

### افزوده‌شده
- **مهاجرت `php-backend/migrations/006_rbac_activities_followups.sql`:**
  جداول `teams`، `custom_roles` (همراه seed نقش‌های `system_admin`, `general_manager`, `ceo`, `sales_manager`, `sales_rep`)،
  `user_access_audit`، `user_activities`، `daily_reports`، `followups`، `followup_history`، `excel_import_batches`
  و ستون‌های `users.{team_id, manager_id, role_scope}`.
- **بک‌اند PHP (`php-backend/src/`):**
  - `rbac.php`: موتور مجوز ۴ نقش + نقش سفارشی `custom_*`، دامنه داده `self|team|unit|all`، مسیرهای `/api/teams`، `/api/roles`، `/api/users/{id}/deactivate` (با انتقال امن پرونده و پیگیری)، `/api/access-audit`.
  - `activities.php`: `/api/activities` (ثبت/ویرایش با `edit_history_json`) و `/api/daily-reports` (تفکیک گزارش ثبت‌شده توسط فرد از آمار محاسبه‌شده از فعالیت‌ها).
  - `followups.php`: `/api/followups` (کارتابل `mine|today|upcoming|overdue|team`)، تکمیل زنجیره‌ای، لغو، تغییر سررسید، انتقال با دلیل اجباری، `/api/followups/{id}/history` و جلوگیری از تکرار با `dedupe_key`.
  - `excel_integrated.php`: `/api/excel/preview`، `/api/excel/commit` و `/api/excel/batches` (تطبیق مسئول با کلید پایدار، ارجاع نام مبهم به `needs_review`، کنترل مجوز تخصیص، پیش‌نمایش اثر بر گزارش‌ها، جلوگیری از تکرار پیگیری در بارگذاری مجدد).
  - گسترش `reports.php`: مسیرهای `/api/reports/personal` و `/api/reports/management`، شاخص واقعی `avgFirstFollowup` (با `null` + `reason` در کمبود داده)، تفکیک تیم و فرد، کیفیت داده و `drilldownLeads`.
- **رابط کاربری React (`src/components/dot/` و `src/lib/`):**
  `TeamAccessManager.tsx`، `PersonalActivityWorkspace.tsx`، `FollowupWorkbench.tsx`، `ManagementReports.tsx`،
  `IntegratedExcelStudio.tsx`، `Stage4Panels.css` و `src/lib/stage4-excel.ts` (قالب نمونه یکپارچه RTL با حفظ صفر ابتدایی + خروجی امن XLSX/CSV با خنثی‌سازی فرمول).
- **آزمون‌ها، نمونه‌ها و مستندات:**
  `php-backend/tests/stage4_suite.mjs` (۷/۷)، `tests/stage4-excel-reports.test.ts` (۴/۴)،
  `samples/integrated-lead-followup-sample.{xlsx,csv}`، `REPORTING.md`، `FOLLOW-UP-WORKFLOW.md` و `EXCEL-WORKFLOW.md`.

### تغییرات سازگار روی فایل‌های موجود
- `php-backend/public/index.php`، `src/crm.php`، `src/leads.php`، `src/management.php`، `src/reports.php`.
- `src/types/crm.ts`، `src/components/dot/{Management,Shell,LeadWorkspace,DataWorkspace}.tsx`.

## مرحله سوم — پرونده کامل، پیوست، نماها و عملیات گروهی
- مهاجرت `005_case_management.sql` و `php-backend/src/cases.php` (`/api/leads/{id}/history`, `/attachments`, `/api/views`, `/api/leads/bulk`, `export?ids=...`).
- رابط: `CaseExtras.tsx`، `SavedViews.tsx`، هشدار خروج از فرم، خروجی XLSX گزارش، قالب نمونه با راهنما.

## مرحله دوم — احراز هویت، بازیابی رمز و گزارش پایه
- مهاجرت `004_password_reset.sql`، `php-backend/src/auth.php`، `reports.php`، `bin/issue-reset.php`.
- رابط: `AuthRecovery.tsx`، `/reset-password`، `ReportsPanel.tsx`، `src/lib/reports.ts`.

## محدودیت‌ها و ناسازگاری‌های شناخته‌شده
1. **`sales_manager` بدون تیم:** برای حفظ سازگاری با داده‌ها و آزمون‌های قبلی، مدیر فروشی که `team_id` ندارد دامنه `all` دارد؛ پس از انتساب به تیم، دامنه `team` کاملاً ایزوله می‌شود.
2. **عدم وجود سرویس Cron یادآوری و SMTP آماده:** ارسال ایمیل بازیابی و یادآوری زمان‌بندی‌شده نیازمند پیکربندی سرور است و در UI شبیه‌سازی نشده‌اند.
3. **حجم اکسل PHP:** هر درخواست `/api/excel/preview` یا `/commit` حداکثر ۲۰۰۰ ردیف و ۸ MiB می‌پذیرد.
4. **برابری Next.js/PostgreSQL:** جداول مهاجرت `005` و `006` فقط در بک‌اند PHP/MariaDB پیاده‌سازی شده‌اند؛ رابط در حالت Next-only این بخش‌ها را صریحاً نیازمند اتصال PHP معرفی می‌کند.
5. **اختلاف تاریخی `crm_settings.id` (`main` در PHP، `workspace` در Next.js)** و دو پیاده‌سازی تقویم شمسی هنوز یکسان‌سازی نشده‌اند.
