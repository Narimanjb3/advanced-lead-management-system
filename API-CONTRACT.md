# قرارداد کامل API — نسخه مرحله چهارم

مرجع عملیاتی: `php-backend/` (PHP 8.1+ و MariaDB). همه درخواست‌های نوشتن JSON نیازمند `Content-Type: application/json`،
`Origin` هم‌دامنه، کوکی نشست `__Host-crm` (در لوکال `crm`) و هدر `X-CSRF-Token` هستند (به‌جز مسیرهای عمومی `login`, `forgot`, `reset`).
**همه درخواست‌های غیر GET از جمله `DELETE` باید بدنه JSON معتبر (مثلاً `{}`) داشته باشند** (تنها استثنا آپلود پیوست با `multipart/form-data`).

---

## ۱. احراز هویت و بازیابی رمز
- `POST /api/auth/login` (عمومی) — `{email, password}` → کوکی نشست و CSRF
- `POST /api/auth/logout` (نشست) — `{}` → ابطال نشست
- `GET /api/auth/me` (نشست) — `{user: {..., teamId, dataScope, teamIds}, rights}`
- `POST /api/auth/password/forgot` (عمومی) — `{email}` → پاسخ همیشه یکسان
- `POST /api/auth/password/reset` (عمومی) — `{token, password}` → تغییر رمز + ابطال تمام نشست‌ها

## ۲. کاربران، تیم‌ها، نقش‌ها و ممیزی دسترسی *(تکمیل‌شده در مرحله ۴)*

| مسیر | متد | مجوز سرور | درخواست / پاسخ و خطاها |
|---|---|---|---|
| `/api/users` | GET | `reports` | فهرست کاربران در محدوده مجاز (`self/team/all`) همراه `teamId, teamName, managerId, roleScope` و شمارنده‌ها |
| `/api/users` | POST / PATCH | `manage` (`system_admin`/`ceo`) | ایجاد/ویرایش با نقش‌های `system_admin`, `general_manager`, `ceo`, `sales_manager`, `sales_rep`, `custom_*` + `teamId`, `managerId`, `roleScope`, `transferTo`, `reason`؛ ثبت در `user_access_audit` و ابطال نشست کاربر هدف |
| `/api/users/{id}/deactivate` | POST | `users`/`manage` | `{transferTo?, allowUnassigned?, reason?}` — اگر پرونده فعال دارد و `transferTo` داده نشده باشد `409`؛ در حالت معتبر: غیرفعال‌سازی، ابطال نشست، انتقال پرونده‌ها و پیگیری‌های باز با ثبت تاریخچه و ممیزی |
| `/api/teams` | GET / POST / PATCH | `reports` (خواندن) / `teams`/`manage` (نوشتن) | `{id?, name, unitName?, managerUserId?, status?}` |
| `/api/roles` | GET / POST / PATCH | `reports` (خواندن) / `roles`/`manage` (نوشتن) | تعریف/ویرایش نقش سفارشی `{roleKey: "custom_...", label, dataScope: "self|team|unit|all", permissions: {...}}`؛ نقش سیستمی قابل ویرایش نیست (`403`) |
| `/api/access-audit` و `/api/users/{id}/audit` | GET | `audit`/`manage` | سوابق تغییرات حساس نقش، تیم، وضعیت و انتقال پرونده‌ها |

## ۳. فعالیت‌های فردی و گزارش روزانه *(جدید در مرحله ۴)*

| مسیر | متد | مجوز سرور | توضیح |
|---|---|---|---|
| `/api/activities` | GET | هر نشست (دامنه‌دار) | فیلترها: `leadId`, `userId`, `teamId`, `type`, `from`, `to`, `page`, `limit`؛ `403` برای کاربر/تیم خارج از دامنه |
| `/api/activities` | POST | `activities`/`edit` + دامنه لید | `{leadId, activityType, title, outcome?, status?, notes?, occurredAt?, nextFollowupDate?, assigneeId?, syncLeadNextDate?}` |
| `/api/activities/{id}` | PATCH | ثبت‌کننده یا مدیر در دامنه | ویرایش فعالیت با ثبت مقادیر قبلی در `edit_history_json` |
| `/api/daily-reports` | GET | هر نشست (دامنه‌دار) | فیلترها: `from`, `to`, `userId` — خروجی شامل `submittedReports` (متن فرد) و `computedActivityStats` (آمار خودکار) به‌صورت جدا |
| `/api/daily-reports` | POST | هر نشست | `{reportDate?, summary, highlights?, blockers?}` (upsert برای هر کاربر/روز) |

## ۴. پیگیری‌های ساختاری *(جدید در مرحله ۴)*

| مسیر | متد | مجوز سرور | توضیح |
|---|---|---|---|
| `/api/followups` | GET | هر نشست (دامنه‌دار) | `bucket=all|mine|today|upcoming|overdue|team`, `status`, `ownerId`, `teamId`, `leadId`, `priority`, `type`؛ خروجی شامل `counts`, `todayJalali`, `effectiveStatus` |
| `/api/followups` | POST | هر نشست + دامنه لید + `canAssignTo` | `{leadId, ownerId?, title, description?, followupType?, priority?, dueDate (شمسی), syncLead?, skipOnDuplicate?}`؛ تکرار → `409` |
| `/api/followups/{id}` | PATCH | دامنه لید (+ `assign` برای تغییر مسئول) | تکمیل (`status:'done', outcome, nextDueDate?`)، لغو (`status:'cancelled', cancelReason`)، تغییر سررسید (`dueDate`)، یا انتقال (`ownerId, reason` الزامی) |
| `/api/followups/{id}/history` | GET | دامنه لید | تاریخچه ایجاد، تغییر وضعیت، تغییر سررسید و انتقال |

## ۵. گزارش‌های فردی و مدیریتی *(گسترش‌یافته در مرحله ۴)*

| مسیر | متد | مجوز سرور | توضیح |
|---|---|---|---|
| `/api/reports` | GET | `reports` (`403` برای `sales_rep`) | گزارش استاندارد قیف، منابع، روند و کارشناسان (سازگار با نسخه قبل) |
| `/api/reports/personal` | GET | هر نشست (`sales_rep` مجاز برای خود؛ `403` برای دیگران) | آمار فردی لیدها، فعالیت‌ها، گزارش روزانه، پیگیری‌ها، `avgFirstFollowup`، کیفیت داده و فرمول‌ها |
| `/api/reports/management` | GET | `reports` (دامنه تیم/واحد/سازمان) | فیلترها: `from, to, userId, teamId, role, status, activityType` — تفکیک تیم‌ها (`teams[]`)، افراد (`people[]`)، `avgFirstFollowup`, `dataQuality`, `drilldownLeads`, `timeSemantics`, `formulas` |

## ۶. اکسل یکپارچه و اکسل کلاسیک *(گسترش‌یافته در مرحله ۴)*

| مسیر | متد | مجوز سرور | توضیح |
|---|---|---|---|
| `/api/excel/preview` | POST | `import`/`sync` (متناسب با `mode`) | `{filename?, mode, rowScope, emptyPolicy, rows:[{row, id?, fields, assigneeId?/assigneeEmail?/assigneeName?, followup?}]}` → `summary`, `reportImpact`, `rows[]` با وضعیت `ready|needs_review|invalid` |
| `/api/excel/commit` | POST | همان بالا | همان بدنه + `requestId` (Idempotency) + `confirmDestructive` برای `overwrite_empty`؛ deduplication خودکار پیگیری‌ها |
| `/api/excel/batches` | GET | `reports`/`import`/`sync` | تاریخچه دسته‌های اکسل یکپارچه |
| `/api/leads/import` & `/api/leads/export` | POST / GET | حسب مجوز | مسیرهای موجود با پشتیبانی `export?ids=...` برای خروجی رکوردهای انتخاب‌شده |

## ۷. سایر مسیرهای موجود (بدون تغییر ناسازگار)
`/api/health` · `/api/workspace` · `/api/stats` · `/api/leads` · `/api/leads/{id}` · `/api/leads/{id}/followup` ·
`/api/leads/{id}/comments` · `/api/leads/{id}/history` · `/api/leads/{id}/attachments` · `/api/leads/batch` ·
`/api/leads/bulk` · `/api/views` · `/api/uuids` · `/api/activity`.
