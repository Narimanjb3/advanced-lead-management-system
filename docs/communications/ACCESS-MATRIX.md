# مرکز ارتباطات — جدول دسترسی (مبنای کد)

مبنا: `4b1f10061bb3571853527a8e692003d48c616216` (main، v0.1.0-alpha.16). مسیرها و قواعد از همین کامیت خوانده شده‌اند.

اصل: رابط کاربری کنترل امنیتی نیست. سرور برای هر رکورد دوباره بررسی می‌کند. ماژول فقط capabilityهای میزبان را می‌خواند؛ نقش را از نام حدس نمی‌زند.

## ۱. نقش‌های واقعی (`php-backend/src/rbac.php::builtInRoleCatalog`، خطوط ۲۶–۸۲)

| نقش | sms | sms_templates | manage | reports | محدودهٔ لید |
|---|---|---|---|---|---|
| system_admin | ✓ | ✓ | ✓ | ✓ | همه (`all`) |
| ceo (نام مستعار سازگاری) | ✓ | ✓ | ✓ | ✓ | همه |
| general_manager | ✓ | ✓ | ✗ | ✓ | همه |
| sales_manager | ✓ | ✓ | ✗ | ✓ | **فقط تخصیص مستقیم به خود** (`scopeSqlFor`، `LEAD-ACCESS.md`) |
| sales_rep | ✓ | ✗ | ✗ | ✗ (`personal_reports` ✓) | **فقط تخصیص مستقیم به خود** |
| نقش سفارشی | از `custom_roles.permissions_json` | — | — | — | طبق `dataScope`؛ حق پیش‌فرض حدس زده نمی‌شود |

تفاوت مهم با `ROLES-PERMISSIONS.md`: آن سند برای مدیر فروش «تیم» می‌نویسد؛ کد کامیت فقط تخصیص مستقیم را اعمال می‌کند. مبنا کد است. عضویت تیم یا چارت به‌تنهایی دسترسی لید نمی‌دهد.

## ۲. عمل‌ها، قاعدهٔ سرور و نمایش در رابط

| عمل | مسیر واقعی | قاعدهٔ سرور (منبع) | capability در ماژول | تأیید |
|---|---|---|---|---|
| دیدن فهرست لیدها | `GET /api/leads` | scope در `records()` (`read.php`) | `viewLeads` = true | تأیید شد |
| دیدن یک پرونده و پیگیری‌هایش | `GET /api/leads/{id}` | `lead()` با `scopeSql` (`crm.php`) | — | تأیید شد |
| فهرست قالب‌ها | `GET /api/sms/templates` | `smsRequireAccess` = حق `sms`؛ غیرمدیر فقط فعال‌ها (`sms.php`) | `viewTemplates` = `sms` | تأیید شد |
| ساخت/ویرایش/فعال‌سازی/حذف قالب | `POST/PATCH/DELETE /api/sms/templates` | `sms_templates` یا `manage`؛ ویرایش: سازنده یا مدیر (`sms.php`) | `manageTemplates` | تأیید شد |
| آماده‌سازی پیام تکی یا صف گروهی | `POST /api/sms/campaigns` | `sms`؛ ۱..۱۰۰۰ لید در scope؛ ترتیب: invalid → duplicate → رضایت → pending | `prepareSingle` / `prepareGroup` = `sms` | تأیید شد |
| فهرست صف‌ها | `GET /api/sms/campaigns` | غیرمدیر فقط صف‌های خودش (`sms.php`) | — | تأیید شد |
| توقف/ادامه/لغو صف | `PATCH /api/sms/campaigns/{id}` | مالک صف (`created_by`) یا `manage` (`smsCampaignOwner`) | `manageQueues` = `sms` (فهرست فقط صف‌های قابل‌دیدن را می‌دهد؛ سرور دوباره بررسی می‌کند) | تأیید شد |
| دریافت شماره و متن گیرنده | `GET …/recipients/{rid}/draft` | `sms` + scope + رضایت `granted` + شماره معتبر (`sms.php`) | — | تأیید شد |
| ثبت «ارسال دستی تأییدشده» یا رد | `PATCH …/recipients/{rid}` | `sms` + مالک + `confirmedByOperator=true` برای `sent_reported` | — | تأیید شد |
| خواندن رضایت یک لید | `GET /api/sms/preferences/{leadId}` | `sms` + لید در scope (`sms.php`) | — (فقط خواندن) | تأیید شد |
| بازکردن شماره‌گیر (`tel:`) | بدون سرور | لینک `tel:` برای هر پروندهٔ غیربایگانی با شماره، بدون حق جدا (`LeadDialogs.tsx:73`) | `openDialer` = true | تأیید شد؛ مجوز اختصاصی **وجود ندارد** |
| ثبت نتیجهٔ تماس/پیگیری | `POST /api/leads/{id}/followup` | scope + غیربایگانی (`crm.php`)؛ بدون چک حق؛ دکمهٔ «ثبت پیگیری» برای همهٔ پروندهٔ غیربایگانی (`LeadDialogs.tsx:76`) | `logCall` = true | تأیید شد؛ مجوز اختصاصی **وجود ندارد** |
| تاریخچهٔ پیامک و ثبت‌های تماس | `GET /api/activity?kind=…` | حق `reports` (`management.php:14-15`)؛ scope بر `actor_id` و لید | `viewHistory` = `reports` | تأیید شد |
| گزارش مدیریتی | `GET /api/reports` | `reports` (`reports.php:25`) | `viewReports` | تأیید شد |
| گزارش شخصی | `GET /api/reports/personal` | در PHP فلگ `personal_reports` بررسی نمی‌شود؛ فقط `userInActorScope` برای کاربر هدف (`reports.php:258-290`) | `viewReports` | تأیید شد؛ **ناهمگونی با UI** |
| ثبت رضایت مستند | `PATCH /api/sms/preferences/{leadId}` | `sms` + `documented=true` | — | در این ماژول رابط ندارد |

## ۳. مواردی که مجوز اختصاصی ندارند

- **بازکردن شماره‌گیر:** پیشنهاد قبلی «نیازمند قرارداد سرور» اشتباه بود. لینک `tel:` بدون چک حق نمایش داده می‌شود. ماژول همین دسترسی را می‌پذیرد و هیچ مجوز جدیدی نمی‌سازد.
- **ثبت نتیجهٔ تماس:** همین وضعیت است. سرور فقط محدودهٔ لید و بایگانی را بررسی می‌کند.
- **تاریخچهٔ یکپارچه:** endpoint اختصاصی وجود ندارد؛ `GET /api/activity` با حق `reports` استفاده می‌شود. کارشناس فروش تاریخچهٔ عمومی ندارد.

## ۴. نقش‌های سفارشی

capabilityها از `session.rights` می‌آیند (فیلد `Capabilities`). ماژول از نام نقش یا `dataScope` برای مجوز استفاده نمی‌کند؛ فقط برای برچسب محدوده.
