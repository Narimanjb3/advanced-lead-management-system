# معماری سامانه — ماژول‌ها، روابط و جریان داده

## ۱. دو پیاده‌سازی، یک قرارداد

```
                    ┌──────────────────────────────────────────┐
                    │            قرارداد API (JSON)            │
                    │   API-CONTRACT.md  ←  مرجع: php-backend  │
                    └──────────────────────────────────────────┘
                          ▲                          ▲
                          │                          │
        ┌─────────────────┴───────────┐   ┌──────────┴──────────────────┐
        │  رابط کاربری (مشترک)         │   │  منطق مشترک (بدون I/O)       │
        │  src/components/dot/*        │   │  src/lib/reports.ts         │
        │  src/types/crm.ts            │   │  src/lib/jalali.ts          │
        │  src/components/dot/ui.tsx   │   └─────────────────────────────┘
        └─────────────────────────────┘
              │                    │
   حالت توسعه │                    │ حالت استقرار (NEXT_PUBLIC_PHP=1)
   request() → /api/...        request() → /api/... روی هاست PHP
        │                              │
┌───────┴──────────────┐    ┌──────────┴────────────────────────┐
│ Next.js App Router   │    │ PHP 8.1+ / MariaDB 11.4           │
│ src/app/api/**/route │    │ php-backend/public/index.php      │
│ src/lib/server-crm   │    │ php-backend/src/{crm,read,leads,  │
│ PostgreSQL + Drizzle │    │   management,import,auth,reports} │
└──────────────────────┘    └───────────────────────────────────┘
```

**اصل جداسازی:** نمایش (`components/dot/*`) از داده (`ui.tsx::request/useRemote` + `lib/*`) جدا است.
در حالت PHP، همان کامپوننت‌ها با همان قرارداد به PHP وصل می‌شوند؛ تنها تفاوت در `request()` و
`fileDownload()` است که توکن CSRF را می‌خوانند و خروجی اکسل را سمت مرورگر می‌سازند.

## ۲. ماژول‌ها و مسئولیت‌ها

| ماژول | مسیر | مسئولیت | وضعیت |
|---|---|---|---|
| احراز هویت | `php-backend/src/common.php` (`login`, `credentials`) | ورود، هش رمز، محدودیت نرخ | عملیاتی |
| نشست و CSRF | `php-backend/src/SessionStore.php` | صدور/ابطال نشست، توکن CSRF | عملیاتی |
| **بازیابی رمز** *(جدید)* | `php-backend/src/auth.php`, `bin/issue-reset.php` | توکن یک‌بارمصرف، ارسال ایمیل اختیاری، CLI | عملیاتی (ایمیل نیازمند پیکربندی) |
| کنترل دسترسی | `php-backend/public/index.php` (`$rights`), `php-backend/src/read.php` (`scopeSql`) | نقش‌محوری و محدودسازی کوئری | عملیاتی |
| **گزارش فروش** *(جدید)* | `php-backend/src/reports.php` | قیف، روند، عملکرد کارشناسان، تعریف شاخص | عملیاتی |
| منطق مشترک گزارش *(جدید)* | `src/lib/reports.ts` | اعتبارسنجی، پنجره زمانی، CSV امن | عملیاتی |
| پرونده‌ها | `php-backend/src/leads.php` (`saveLead`), `src/crm.php` | ایجاد/ویرایش/بایگانی، کلید یکتا | عملیاتی |
| پیگیری و گفتگو | `php-backend/src/crm.php` | گزارش تماس (Idempotent)، یادداشت | عملیاتی |
| اکسل | `php-backend/src/import.php`, `src/app/api/leads/import` | ورود/همگام/خروجی | PHP ناقص نسبت به Next.js |
| مدیریت و تنظیمات | `php-backend/src/management.php` | کاربران، تنظیمات، UUID | عملیاتی |
| قفل همزمانی | `php-backend/src/TransactionLock.php` | قفل ردیف `transaction_locks` | عملیاتی |
| رابط نمایش | `src/components/dot/*` | داشبورد، جدول، دیالوگ‌ها | عملیاتی |
| **پنل گزارش** *(جدید)* | `src/components/dot/ReportsPanel.tsx` | فیلتر، نمودار، جدول، خروجی | عملیاتی |
| **بازیابی رمز رابط** *(جدید)* | `src/components/dot/AuthRecovery.tsx` | فرم‌های بازیابی | عملیاتی در حالت PHP |

## ۳. روابط موجودیت‌ها

```
users ──┬──< leads (assigned_to)                SET NULL
        ├──< user_credentials (1:1)             CASCADE
        ├──< auth_sessions                      CASCADE
        ├──< password_resets *(جدید)*           CASCADE
        ├──< followup_logs (user_id)            SET NULL
        ├──< lead_comments (user_id)            SET NULL
        └──< crm_activity (actor_id)            SET NULL

leads ──┬──< followup_logs                      CASCADE
        ├──< lead_comments                      CASCADE
        └──< crm_activity (lead_id)             SET NULL

crm_settings (id='main')  →  ردیف یکتا، ستون config (JSON)
import_logs ──> users (imported_by)
transaction_locks (crm_data, crm_admin)  →  قفل ردیفی
login_limits  →  محدودیت نرخ IP/ایمیل
```

**سیاست حذف:** حذف فیزیکی پرونده در جریان عادی وجود ندارد؛ بایگانی با `status='archived'` انجام می‌شود
تا UUID، تاریخچه تماس و پیام‌ها حفظ شوند.

## ۴. جریان داده اصلی

### ۴.۱ ورود (Login)
```
POST /api/auth/login
  → بررسی نوع/طول ورودی
  → پاک‌سازی رکوردهای منقضی login_limits و auth_sessions
  → ثبت تلاش برای هر دو کلید (IP و ایمیل) با سقف ۶۰ و ۱۰ در ۱۰ دقیقه
  → password_verify (با هش تله برای یکسان‌سازی زمان پاسخ)
  → SessionStore::create → کوکی __Host-crm + __Host-crm_csrf
```

### ۴.۲ هر درخواست نوشتن
```
dispatch()
  → بررسی HTTPS/دامنه، Origin دقیق، Content-Type، سقف حجم بدنه (۸ MiB)
  → BEGIN + TransactionLock('crm_data')
  → (اگر مسیر بازیابی عمومی است) publicRecovery() و پایان
  → SessionStore::find → 401 اگر بی‌اعتبار
  → verifyCsrf → 403 اگر ناهمسان
  → crm() → مسیر مربوطه
  → COMMIT  (یا ROLLBACK و کد 409 برای خطای تکراری بودن)
```

### ۴.۳ بازیابی رمز *(جدید)*
```
forgot(email)  →  پاسخ همیشه یکسان (جلوگیری از شمارش حساب)
  → rate limit (۱۰/IP و ۵/ایمیل در ۱۰ دقیقه)
  → اگر حساب فعال: حذف توکن‌های قبلی، تولید ۳۲ بایت تصادفی،
    ذخیره فقط SHA-256 با انقضای ۳۰ دقیقه، ارسال ایمیل (اختیاری)
reset(token, password)
  → rate limit (۳۰/IP)
  → SELECT ... FOR UPDATE روی توکن معتبر/منقضی‌نشده/کاربر فعال
  → credentials() → password_hash + حذف همه نشست‌های کاربر
  → علامت‌گذاری used_at و حذف توکن‌های باز
```

### ۴.۴ گزارش فروش *(جدید)*
```
GET /api/reports?from&to&assignedTo&status
  → assert(reports) → 403 برای کارشناس
  → اعتبارسنجی تاریخ/بازه/UUID/وضعیت → 400
  → تبدیل بازه تهران به بازه UTC
  → پرس‌وجوهای فقط‌خواندنی روی leads و followup_logs با scopeSql()
  → محاسبه closeRate، قیف، نتیجه تماس، سری روزانه (پُرکردن صفرها)، عملکرد کارشناسان
  → پاسخ شامل definitions (تعریف شاخص‌ها) و empty
```

### ۴.۵ خروجی اکسل در حالت PHP
```
GET /api/leads/export  →  PHP فقط JSON برمی‌گرداند
  → رابط: fileDownload() در حالت NEXT_PUBLIC_PHP=1 همان JSON را می‌خواند
  → سطرها را با ستون‌های قرارداد می‌سازد
  → CSV با csvCell() (محافظت از تزریق فرمول) یا XLSX با @e965/xlsx ساخته می‌شود
```

## ۵. مناطق زمانی و تقویم

| لایه | رفتار |
|---|---|
| ذخیره‌سازی | `created_at`/`updated_at` در UTC (`DATETIME(3)` + `SET time_zone='+00:00'`) |
| کسب‌وکار | تاریخ شمسی `YYYY/MM/DD` در `next_action_date` |
| گزارش | ورودی میلادی `YYYY-MM-DD`، محاسبه در `Asia/Tehran` (UTC+03:30، بدون DST) |
| نمایش رابط | تبدیل با `Intl.DateTimeFormat('...-u-ca-persian-...')` در `src/lib/jalali.ts` |
| سمت PHP | محاسبه شمسی با جدول سال‌های ۱۳۰۰–۱۴۹۹ در `src/leads.php::startDay()` |

> **ریسک شناخته‌شده:** دو پیاده‌سازی مستقل تقویم شمسی (PHP و JS) وجود دارد. در مرز شب/ماه ممکن است
> اختلاف یک روز پیش آید. در این مرحله تغییر نکرده است؛ توصیه: یک مرجع واحد انتخاب شود.

## ۶. نقاط تکامل آینده (بدون تغییر در این مرحله)

1. **تفکیک نقش «مدیر سیستم» و «مدیر کل»** — فعلاً هر دو در `ceo` هستند.
2. **تیم/شعبه** برای محدودسازی دامنه مدیر فروش (فعلاً دید کل سازمان).
3. **جدول `deals`** برای فروش به‌عنوان فرآیند (مبلغ، مرحله قیف، تاریخ بستن).
4. **جایگزینی قفل سراسری `crm_data`** با قفل ردیفی برای بار همزمان بالاتر.
5. **جداول `import_jobs`** برای ورود اکسل حجیم در PHP با پیشرفت polling.
6. **یکسان‌سازی تقویم شمسی** بین PHP و JS.
