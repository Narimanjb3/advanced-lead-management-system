# راهنمای ادغام با مخزن اصلی (INTEGRATION)

**نسخه مبنا:** `Narimanjb3/advanced-lead-management-system` شاخه `main`، commit
`aacdc3dc73b488bd519f1014d89955d8080ea0a8`. وابستگی‌های `package.json` و `package-lock.json` بدون تغییرند و
هیچ وابستگی Composer به `php-backend` اضافه نشده است.

## مراحل ادغام امن

1. ایجاد شاخه جدید از `main`:
   ```bash
   git checkout -b feature/crm-rbac-followups-reports-excel
   ```
2. جایگزینی محتوای بسته روی شاخه (بسته فاقد `node_modules`، `.next`، `out`، `.env` و `config.local.php` است).
3. مرور خط‌به‌خط فایل‌های موجودِ تغییرکرده (جدول زیر) با `git diff`.
4. اجرای `npm ci && npx next typegen && npx tsc --noEmit && npx eslint . && npm run build`.
5. اعمال دستی مهاجرت‌های `004`، `005` و `006` روی یک دیتابیس آزمایشی MariaDB 11.4 (پس از پشتیبان‌گیری).
6. اجرای هر ۵ مجموعه آزمون PHP + هر ۲ مجموعه آزمون TypeScript + `production-safety.test.mjs`.

## فایل‌های جدید مرحله چهارم

- **بک‌اند و دیتابیس:** `php-backend/migrations/006_rbac_activities_followups.sql`،
  `php-backend/src/rbac.php`، `php-backend/src/activities.php`، `php-backend/src/followups.php`،
  `php-backend/src/excel_integrated.php`، `php-backend/tests/stage4_suite.mjs`
- **رابط و منطق مشترک:** `src/lib/stage4-excel.ts`، `src/components/dot/Stage4Panels.css`،
  `src/components/dot/TeamAccessManager.tsx`، `src/components/dot/PersonalActivityWorkspace.tsx`،
  `src/components/dot/FollowupWorkbench.tsx`، `src/components/dot/ManagementReports.tsx`،
  `src/components/dot/IntegratedExcelStudio.tsx`، `tests/stage4-excel-reports.test.ts`
- **مستندات و نمونه‌ها:** `REPORTING.md`، `FOLLOW-UP-WORKFLOW.md`، `EXCEL-WORKFLOW.md`،
  `samples/integrated-lead-followup-sample.xlsx`، `samples/integrated-lead-followup-sample.csv`

*(فایل‌های جدید مراحل ۲ و ۳ نیز به‌صورت کامل در بسته حفظ شده‌اند.)*

## فایل‌های موجودِ تغییرکرده و نقاط احتمال تعارض

| فایل | تغییر اعمال‌شده (مراحل ۲ تا ۴) | احتمال تعارض و نحوه حل |
|---|---|---|
| `php-backend/public/index.php` | بارگذاری `auth.php`، مقدار اولیه `$body=[]`، استثنای `multipart/form-data` برای پیوست‌ها، مسیرهای عمومی بازیابی، و جایگزینی چک ثابت ۳ نقش با `resolveAccess($actor, $settings)` | **متوسط:** اگر روتر در شاخه تیم تغییر کرده، همین ۴ بلوک افزودنی را حفظ کنید |
| `php-backend/src/crm.php` | بارگذاری `rbac/reports/cases/activities/followups/excel_integrated`، فراخوانی dispatcherها پیش از `switch`، مسیرهای `/api/auth/me` و `/api/reports/{,personal,management}`، و قلاب‌های تاریخچه در عملیات لید | **متوسط:** دیسپچرهای جدید مستقل‌اند و قبل از switch قرار می‌گیرند |
| `php-backend/src/leads.php` | تفویض `scopeSql()` به `scopeSqlFor()`، بررسی `canAssignTo()` در تغییر مسئول، تزئین `decorateCase()` در `lead()` | **کم** |
| `php-backend/src/read.php` | پشتیبانی پارامتر `ids` در `conditions()` برای خروجی رکوردهای انتخاب‌شده | **کم** |
| `php-backend/src/management.php` | پشتیبانی نقش‌های جدید/سفارشی (`validRoleKey`), فیلدهای `teamId/managerId/roleScope`، انتقال `transferTo` در غیرفعال‌سازی، فیلتر دامنه تیمی در `GET /api/users` و ثبت `user_access_audit` | **متوسط:** هنگام تعارض، چک `validRoleKey` و `logAccessAudit` حفظ شود |
| `php-backend/src/reports.php` | گسترش `/api/reports` + افزودن `personalReportSummary()` و `managementReportSummary()` و `computeAvgFirstFollowup()` | **کم تا متوسط** |
| `php-backend/config.example.php` | افزودن کلیدهای placeholder بازیابی رمز (`reset_base_url`, `reset_mail_from`) | **کم** |
| `src/types/crm.ts` | افزودن `system_admin`, `general_manager`, `DataScope`, `roleLabel()`, فیلدهای تیم روی `User` و برچسب روی `Lead` | **کم** |
| `src/app/page.tsx` | اتصال `ForgotPasswordPanel` در صفحه ورود | **کم** |
| `src/components/dot/Shell.tsx` | دسترسی منوی گزارش برای `personal_reports` (کارشناس فقط نمای فردی را می‌بیند) | **کم** |
| `src/components/dot/Management.tsx` | اتصال `ManagementReports`, `PersonalActivityWorkspace`, `ReportsPanel` و `TeamAccessManager` | **متوسط:** بخش `ReportsView` و تب `team` در `ControlView` |
| `src/components/dot/LeadWorkspace.tsx` | اتصال `FollowupWorkbench` (در حالت `followups`)، `SavedViews` و دکمه خروجی CSV انتخاب‌ها | **متوسط** |
| `src/components/dot/LeadDialogs.tsx` | اتصال `CaseExtras` و هشدار خروج فرم ذخیره‌نشده (`useUnsavedGuard`) | **متوسط** |
| `src/components/dot/DataWorkspace.tsx` | اتصال `IntegratedExcelStudio` و دکمه «قالب نمونه + راهنما» | **کم** |

**حذف فایل:** هیچ فایل سورس اصلی حذف نشده است. `README.md` و `ARCHITECTURE.md` اصلی مخزن برای حفظ دسترسی در `docs/UPSTREAM-README.md` و `docs/UPSTREAM-ARCHITECTURE.md` قرار دارند.

## سازگاری داده‌های موجود

- نقش قدیمی `ceo` به‌صورت کامل پشتیبانی و معادل `system_admin` نگه داشته شده است؛ هیچ کاربری قفل نمی‌شود.
- مدیر فروش بدون تیم به‌طور پیش‌فرض فقط به داده‌های خود و افراد تحت مدیریت مستقیم دسترسی دارد. پیش از انتشار، تیم‌ها و سطح دسترسی کاربران موجود بررسی شوند؛ دسترسی سراسری فقط با تنظیم صریح مدیر مجاز است.
- تمام جداول مراحل ۲ تا ۴ در مهاجرت‌های `004..006` **افزودنی** هستند و هیچ ستون موجودی حذف یا بازنویسی نشده است.
