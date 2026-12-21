# قوانین گردش کار پیگیری‌ها (FOLLOW-UP-WORKFLOW)

این سند قوانین تجاری، فنی و محدودیت‌های میزبانی برای ماژول پیگیری‌های ساختاری
(`php-backend/src/followups.php`، مهاجرت `006_rbac_activities_followups.sql` و `src/components/dot/FollowupWorkbench.tsx`) را مستند می‌کند.

---

## ۱. مدل داده و فیلدها

هر پیگیری شامل موارد زیر است:
- `leadId`: پرونده لید مرتبط (الزامی؛ کنترل دسترسی سرور روی پرونده انجام می‌شود؛ پرونده بایگانی‌شده مجاز نیست).
- `ownerId`: کارشناس مسئول پیگیری (کاربر فعال و در محدوده مجوز تخصیص کاربر ثبت‌کننده).
- `createdBy`: ثبت‌کننده پیگیری.
- `teamId`: تیم مسئول پیگیری (مشتق از `users.team_id`).
- `title`: عنوان (۲ تا ۲۰۰ نویسه) و `description` (اختیاری).
- `followupType`: یکی از `call`, `message`, `meeting`, `quote`, `visit`, `other`.
- `priority`: از فهرست اولویت‌های تنظیم‌شده (`فوری`, `بالا`, `متوسط`, `پایین`).
- `dueDate`: تاریخ سررسید شمسی استاندارد `YYYY/MM/DD` (اعتبارسنجی دقیق ماه و سال کبیسه).
- `status`: وضعیت ذخیره‌شده (`scheduled`, `done`, `cancelled`).
- `effectiveStatus`: وضعیت محاسبه‌شده در خروجی API — اگر `status = 'scheduled'` و `dueDate < today()` در منطقه زمانی `Asia/Tehran` باشد، مقدار **`overdue`** (`isOverdue = true`) برمی‌گردد.

---

## ۲. چرخه وضعیت و قوانین تغییر

| تغییر وضعیت / رویداد | پیش‌شرط سمت سرور | ثبت تاریخچه (`followup_history`) | اثر جانبی |
|---|---|---|---|
| ایجاد (`POST /api/followups`) | پرونده فعال در دامنه، سررسید شمسی معتبر، `dedupe_key` یکتا | `event_type = 'create'` | در صورت `syncLead=true` یا خالی بودن موعد پرونده، `leads.next_action_date` همگام می‌شود |
| انجام (`PATCH` با `status='done'`) | ثبت `outcome` (حداقل ۲ نویسه) الزامی است | `event_type = 'status.done'` + زمان `completed_at` | در صورت ارسال `nextDueDate`، پیگیری بعدی به‌صورت زنجیره‌ای ساخته می‌شود |
| لغو (`PATCH` با `status='cancelled'`) | ثبت `cancelReason` (حداقل ۳ نویسه) الزامی است | `event_type = 'status.cancelled'` + زمان `cancelled_at` | پیگیری از صف امروز/معوق خارج و سوابق حفظ می‌شود |
| تغییر سررسید (`PATCH` با `dueDate` جدید) | تاریخ شمسی معتبر | `event_type = 'reschedule'` با `from_due_date` و `to_due_date` | اگر وضعیت `scheduled` باشد، موعد پرونده به‌روزرسانی می‌شود |
| انتقال / تخصیص مجدد (`PATCH` با `ownerId` جدید) | مجوز `assign`/`manage`، مقصد فعال و در دامنه، **ثبت `reason` (حداقل ۳ نویسه) الزامی** | `event_type = 'reassign'` با `from_owner_id`، `to_owner_id` و `reason` | تیم پیگیری (`team_id`) به تیم مسئول جدید به‌روزرسانی می‌شود |
| انتقال هنگام غیرفعال‌سازی کاربر (`POST /api/users/{id}/deactivate`) | کاربر مقصد فعال | `event_type = 'handover'` | تمام پیگیری‌های `scheduled` کاربر غیرفعال به مقصد منتقل می‌شوند |

---

## ۳. کارتابل‌ها (`GET /api/followups?bucket=...`)

| `bucket` | منطق فیلتر سرور |
|---|---|
| `mine` | `owner_id = actor.id` در پرونده‌های مجاز |
| `today` | `status = 'scheduled' AND due_date = today()` |
| `overdue` | `status = 'scheduled' AND due_date < today()` |
| `upcoming` | `status = 'scheduled' AND due_date > today()` |
| `team` | پیگیری‌های کل اعضای در دامنه (`scopeUserIds`) برای مدیران تیم/سازمان (برای کارشناس محدود به خود) |

---

## ۴. قانون جلوگیری از پیگیری تکراری

برای هر پیگیری یک `dedupe_key` قطعی ساخته می‌شود:
```text
SHA-256( leadId + "|" + dueDate + "|" + followupType + "|" + lowercase_trimmed(title) )
```
- در ثبت مستقیم از UI/API: اگر `dedupe_key` از قبل موجود باشد، سرور خطای **`409 Conflict`** برمی‌گرداند.
- در ورود اکسل یا پیگیری زنجیره‌ای (`skipOnDuplicate: true`): رکورد تکراری بدون ایجاد خطا و بدون ثبت مضاعف رد (`deduped: true`) می‌شود.

---

## ۵. تاریخ شمسی و منطقه زمانی

- تمام مقایسه روزهای «امروز / آینده / معوق» با تابع `today()` در `php-backend/src/leads.php` بر مبنای منطقه زمانی ثابت **`Asia/Tehran` (UTC+03:30، بدون DST)** انجام می‌شود.
- مهرهای زمانی سیستم (`created_at`, `completed_at`, `cancelled_at`) در MariaDB به‌صورت UTC (`DATETIME(3)`) نگهداری می‌شوند.
- تاریخ‌های نامعتبر مانند `1405/13/40` یا روز ۳۰ اسفند در سال غیرکبیسه در سرور با `400` رد می‌شوند.

---

## ۶. یادآوری خودکار (صراحت در مورد زیرساخت)

**وضعیت فعلی: یادآوری ارسال خودکار (ایمیل/پیامک/پوش) هنوز پیاده‌سازی نشده است**؛ زیرا روی هاست اشتراکی بدون سرویس Node دائمی، ارسال زمان‌بندی‌شده نیازمند دو زیرساخت واقعی است:
1. **Cron Job هاست** (مثلاً هر ۱۵ دقیقه اجرای `php bin/send-reminders.php` خارج از `public_html`)؛
2. **کانال ارسال پیکربندی‌شده** (SMTP معتبر یا درگاه پیامک تاییدشده، به‌همراه جدول `reminder_deliveries` برای جلوگیری از ارسال تکراری).

در حال حاضر یادآوری‌ها **به‌صورت واقعی در کارتابل درون‌برنامه‌ای** (شمارنده‌های «امروز» و «معوق» در هدر و کارتابل) بر مبنای داده واقعی نمایش داده می‌شوند و هیچ اعلان آزمایشی یا ساختگی به‌عنوان یادآوری واقعی نشان داده نمی‌شود.
