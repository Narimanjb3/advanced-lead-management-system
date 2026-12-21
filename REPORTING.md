# تعریف شاخص‌ها، فرمول‌ها و سناریوهای آزمون گزارش‌گیری (REPORTING)

این سند مرجع رسمی محاسبات در مسیرهای `GET /api/reports`، `GET /api/reports/personal` و
`GET /api/reports/management` در `php-backend/src/reports.php` است.
تمام مقادیر مستقیماً از پایگاه داده MariaDB و با رعایت محدوده دسترسی سمت سرور (`scopeSqlFor`) محاسبه می‌شوند؛
در صورت کمبود داده معتبر، عدد ساختگی تولید نمی‌شود و مقدار `null` همراه با `reason` بازگردانده می‌شود.

---

## ۱. تفکیک زمان‌ها (جلوگیری از گزارش گمراه‌کننده)

| موجودیت | ستون زمان در گزارش | زمان ثبت جداگانه | توضیح |
|---|---|---|---|
| پرونده لید | `leads.created_at` (زمان ایجاد) | `leads.updated_at` / `last_activity_at` | بازه `from..to` به منطقه زمانی `Asia/Tehran` (UTC+03:30) تبدیل و با `created_at` مقایسه می‌شود. |
| فعالیت فردی | `user_activities.occurred_at` (زمان انجام) | `user_activities.created_at` (زمان ثبت) | اگر کارشناس فعالیت دیروز را امروز ثبت کند، در آمار زمان انجام واقعی محاسبه می‌شود. |
| پیگیری ساختاری | `followups.created_at` (ایجاد) و `due_date` (سررسید شمسی) | `completed_at` / `cancelled_at` | معوق‌بودن فقط بر اساس مقایسه `due_date < today()` در تقویم شمسی تهران برای وضعیت `scheduled` است. |
| گزارش روزانه فردی | `daily_reports.report_date` (تاریخ گزارش) | `daily_reports.created_at` / `updated_at` | کاملاً جدا از آمار محاسبه‌شده از فعالیت‌ها نمایش داده می‌شود. |

---

## ۲. جدول شاخص‌ها، فرمول، واحد و مخرج

| شاخص | فرمول دقیق | واحد | مخرج | رفتار هنگام صفر بودن مخرج یا کمبود داده |
|---|---|---|---|---|
| `leads.total` | تعداد `leads` در محدوده مجاز با `status != 'archived'` در بازه `created_at` | پرونده | — | `0` (با `empty: true` اگر همه صفر باشند) |
| `leads.assigned` | `SUM(assigned_to IS NOT NULL)` در پرونده‌های بازه | پرونده | — | `0` |
| `leads.unassigned` | `SUM(assigned_to IS NULL)` در پرونده‌های بازه | پرونده | — | `0` (همچنین در `dataQuality.unassignedLeads` هشدار داده می‌شود) |
| `leads.active` | `SUM(status = 'active')` (تصویر لحظه‌ای فعلی) | پرونده | — | `0` |
| `leads.converted` (`won`) | `SUM(status = 'won')` | پرونده | — | `0` |
| `leads.lost` | `SUM(status = 'lost')` | پرونده | — | `0` |
| `leads.conversionRate` | `converted ÷ leads.total` (گردشده تا ۴ رقم اعشار) | نسبت `0..1` (در رابط/اکسل درصد) | `leads.total` | `null` |
| `leads.closeRate` | `converted ÷ (converted + lost)` | نسبت `0..1` | `converted + lost` | `null` |
| `activities.computedTotal` | تعداد رکوردهای `user_activities` در بازه `occurred_at` | فعالیت | — | `0` |
| `activities.legacyCallReports` | تعداد رکوردهای `followup_logs` در بازه `created_at` | گزارش تماس | — | `0` |
| `activities.submittedDailyReports` | تعداد رکوردهای `daily_reports` در بازه `report_date` | گزارش فردی | — | `0` — **از `computedTotal` کاملاً جدا است** |
| `followups.scheduled` | `SUM(status='scheduled' AND due_date >= todayJalali)` | پیگیری | — | `0` |
| `followups.overdue` | `SUM(status='scheduled' AND due_date < todayJalali)` | پیگیری | — | `0` |
| `followups.done` | `SUM(status='done')` | پیگیری | — | `0` |
| `followups.cancelled` | `SUM(status='cancelled')` | پیگیری | — | `0` |
| `avgFirstFollowup.valueHours` | `AVG(MIN(first_followup_ts) - lead.created_at) / 3600` روی پرونده‌هایی که حداقل یک پیگیری/فعالیت معتبر پس از ایجاد دارند | ساعت (`hour`) | `sampleSize` | **`null` + فیلد `reason` فارسی** و نمایش `excludedCount` (تعداد پرونده بدون پیگیری پس از ایجاد) |

---

## ۳. تفکیک «گزارش ثبت‌شده توسط شخص» و «آمار محاسبه‌شده از فعالیت‌ها»

در مسیرهای `/api/daily-reports` و `/api/reports/{personal,management}`:
- **گزارش ثبت‌شده توسط شخص (`submittedReports` / `submittedDailyReports`):** متنی است که خود کاربر در پایان روز (`summary`, `highlights`, `blockers`) ثبت می‌کند.
- **آمار محاسبه‌شده از فعالیت‌ها (`computedActivityStats` / `activities.computedTotal`):** شمارش خودکار سرور از فعالیت‌های واقعی ثبت‌شده روی پرونده‌های مجاز (`call`, `message`, `meeting`, `note`, `followup`, `negotiation`, `other`).

این دو هرگز با هم جمع یا جایگزین یکدیگر نمی‌شوند.

---

## ۴. شاخص‌های کیفیت داده و شفافیت پشت اعداد

هر پاسخ `/api/reports/management` و `/api/reports/personal` شامل دو بخش کنترلی است:
1. `dataQuality`: تعداد پرونده‌های **بدون مسئول** (`unassignedLeads`)، پرونده‌های **بدون پیگیری پس از ایجاد** (`leadsWithoutFollowup`) و پرونده‌های **بدون منبع جذب** (`missingSourceLeads`).
2. `drilldownLeads`: تا ۲۵ نمونه واقعی و مجاز از پرونده‌های تشکیل‌دهنده آمار برای بررسی مستقیم توسط کاربر.

---

## ۵. محدوده دسترسی گزارش‌ها

| نقش | `/api/reports` | `/api/reports/management` | `/api/reports/personal` |
|---|---|---|---|
| مدیر سیستم / `ceo` | کل سازمان | کل سازمان + همه تیم‌ها و افراد | خود یا هر کاربر |
| مدیر کل (`general_manager`) | کل سازمان | کل سازمان + همه تیم‌ها و افراد | خود یا هر کاربر |
| مدیر فروش (`sales_manager` دارای تیم) | فقط تیم خود | فقط تیم خود (`403` برای تیم دیگر) | خود یا اعضای تیم خود (`403` برای خارج از تیم) |
| کارشناس فروش (`sales_rep`) | `403` | `403` | فقط خود (`403` برای هر `userId` دیگر) |
| نقش سفارشی | تابع `permissions.reports` و `dataScope` | تابع `permissions.reports` و `dataScope` | تابع `dataScope` |

---

## ۶. سناریوهای آزمون شاخص‌ها (اجراشده در `stage4_suite.mjs` و `reports-lib.test.ts`)

1. **پرونده با فعالیت پس از ایجاد (تیم الف):** `avgFirstFollowup.valueHours` عدد غیرمنفی و `sampleSize >= 1`.
2. **پرونده بدون هیچ پیگیری (تیم ب):** `avgFirstFollowup.valueHours === null`، `sampleSize === 0` و `reason` توضیح فارسی روشن دارد (بدون تولید صفر ساختگی).
3. **بازه بدون داده:** `empty === true` و نرخ‌ها `null`.
4. **جداسازی تیمی در گزارش مدیریتی:** درخواست مدیر تیم الف برای `teamId` تیم ب یا `userId` کارشناس تیم ب با `403` رد می‌شود.
5. **دسترسی گزارش فردی کارشناس:** کارشناس الف گزارش خود را می‌بیند، اما درخواست `userId` کارشناس ب با `403` رد می‌شود.
6. **خروجی امن CSV و Excel:** نام تیم/کارشناس شروع‌شونده با `=`، `+`، `-` یا `@` با `'` خنثی می‌شود؛ XLSX جهت `RTL: true` و CSV دارای BOM (`\uFEFF`) است.
