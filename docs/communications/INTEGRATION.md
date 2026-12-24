# ادغام «مرکز ارتباطات» در SAZA CRM (یک صفحه)

**مبنای ادغام:** `Narimanjb3/advanced-lead-management-system` · `main` · `4b1f10061bb3571853527a8e692003d48c616216` · `v0.1.0-alpha.16`.
**وضعیت ادغام:** ماژول به مسیر قدیمی `#sms` متصل شده و عنوان منو «مرکز ارتباطات» است. PHP و MariaDB تغییری ندارند؛ روی هاست چیزی نصب نشده است.

## ۱. جدول مسیر مبدأ → مقصد

| مبدأ داخل ZIP | مقصد در مخزن | نقش |
|---|---|---|
| `src/components/dot/communications/CommunicationsFeature.tsx` | همان مسیر | کامپوننت ریشه (client) |
| `…/communications.context.tsx`, `communications.types.ts`, `communications.logic.ts`, `communications.ui.tsx` | همان مسیر | قرارداد، منطق و اجزای داخلی |
| `…/communications.overview.tsx`, `communications.compose.tsx`, `communications.queues.tsx`, `communications.calls.tsx`, `communications.library.tsx` | همان مسیر | نماها |
| `…/communications-feature.css` | همان مسیر | استایل محدود به `.saza-comm` |
| `…/CommunicationsHost.tsx` | همان مسیر | **آداپتور** به API client واقعی (`@/components/dot/ui`, `@/lib/jalali`, `@/types/crm`) |
| `tests/communications.logic.test.ts` | `tests/` | تست منطق |
| `tests/communications.render.test.tsx` | `tests/` | تست رندر |
| `docs/communications/*` | `docs/communications/` | این راهنما، جدول دسترسی، قرارداد پیشنهادی |

فایل‌های عملیاتی موجودِ PHP، احراز هویت، Excel و لیدها دست‌نخورده‌اند. دو فایل موجود `src/app/page.tsx` و `src/components/dot/Shell.tsx` فقط برای جایگزینی نمای صفحه و برچسب منو تغییر کرده‌اند. نام‌های `…/ui.tsx` و `…/CommunicationsHost.tsx` فقط داخل پوشهٔ ماژول‌اند.

## ۲. اتصال به پوسته (تصمیم با مالک محصول)

اتصال صفحه و منو انجام شده است:

مسیر و کلید دسترسی موجود `sms` حفظ شده‌اند؛ لینک‌های قدیمی `#sms` همچنان همان صفحه را باز می‌کنند. عنوان قابل‌مشاهدهٔ منو «مرکز ارتباطات» شده و صفحهٔ قدیمی `SmsCenter` دیگر در آن شاخه render نمی‌شود. پیوند تماس از پروندهٔ لید نیز به صفحهٔ ماژول منتقل نشده است؛ تماس از نماهای خود مرکز در دسترس است.

استایل: `CommunicationsHost.tsx` خودش `communications-feature.css` را import می‌کند (مشابه `Stage4Panels.css` در `OrganizationChart.tsx`). نیازی به تغییر `globals.css` نیست.

## ۳. وابستگی‌ها

هیچ وابستگی تازهٔ npm لازم نیست. `react`، `lucide-react`، `@/components/dot/ui`، `@/lib/jalali`، `@/types/crm` همه در مخزن موجودند.

## ۴. قراردادهای واقعی که ماژول استفاده می‌کند

جدول کامل در `api-contract.proposed.json` (بخش `verified`) و جدول دسترسی در `ACCESS-MATRIX.md`. خلاصه:

- پیامک (فقط `NEXT_PUBLIC_PHP=1`): `/api/sms/templates`, `/api/sms/campaigns…`, `/api/sms/preferences/{id}`. ساخت صف، توقف/لغو، پیش‌نویس و ثبت دستی همه با مسیرهای موجود `sms.php`.
- تماس: `POST /api/leads/{id}/followup` (هر دو بک‌اند). شماره‌گیر فقط لینک `tel:` است.
- تاریخچه: `GET /api/activity?kind=…` با حق `reports`.
- بازکردن `sms:` یا `tel:`: بدون سرور؛ نتیجه با تأیید کاربر ثبت می‌شود. «احتمال بازشدن» تحویل یا تماس را ثابت نمی‌کند.

## ۵. محدودیت‌ها

- فهرست انتخاب لیدها از ۱۰۰ موردی استفاده می‌کند که API فعلی در یک درخواست برمی‌گرداند؛ جست‌وجوی سرور برای صف گروهی استفاده نمی‌شود.
- رضایت لیدها با درخواست‌های محدود و دسته‌ای کوچک از رابط خوانده می‌شود؛ endpoint تجمیعیِ رضایت در PHP وجود ندارد.
- در حالت `NEXT_PUBLIC_PHP≠1` بخش پیامک خطای صریح می‌دهد؛ `src/app/api` مسیر `sms` ندارد.
- تاریخچهٔ پیامک فقط برای نقش‌های دارای `reports` است. کارشناس فروش فقط ثبت‌های همان لیدها را از پروندهٔ لید می‌بیند.
- دادهٔ نمونه (`communications.demo.ts`) در ZIP نیست.

## ۶. بررسی‌های اجراشده در کپی ادغام

- `npm ci` با cache روی درایو F و `npm run lint` و `npm run typecheck` موفق شدند.
- تست‌های منطق ماژول ۲۶/۲۶، رندر ۱۳/۱۳ و تست رگرسیون گزارش‌ها ۹/۹ موفق شدند.
- build استاتیک PHP با `SAZACRM_STATIC_EXPORT=1 npm run build -- --webpack` اجرا شده؛ نتیجهٔ نهایی در گزارش آزمون نسخه ثبت می‌شود.
- این بررسی‌ها جایگزین اجرای API واقعی، مرورگر روی هاست یا آزمون دستگاه برای `sms:` و `tel:` نیستند.

## ۷. آنچه نامطمئن است

- رفتار واقعی `sms:`/`tel:` روی iOS/Android آزمایش نشده است.
- ارسال گروهی خودکار وجود ندارد. برنامه برای هر گیرنده پیش‌نویس گوشی را باز می‌کند و اپراتور باید ارسال را انجام و نتیجه را در صف ثبت کند؛ تحویل پیامک قابل اثبات نیست.
- چارت سازمانی و ساختار نقش‌ها در این بسته تغییر نکرده‌اند؛ این ZIP فقط مرکز ارتباطات را ادغام می‌کند.
