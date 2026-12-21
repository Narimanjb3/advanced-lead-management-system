# استقرار روی هاست اشتراکی (PHP + MariaDB)

> هیچ سرویس Node.js دائمی لازم نیست. Node فقط در زمان ساخت رابط (`SAZACRM_STATIC_EXPORT=1 npm run build`) استفاده می‌شود.

## ۱. پیش‌نیازهای سرور

| مورد | حداقل | یادداشت |
|---|---|---|
| PHP | **8.1+** | کد از `match`, `array_is_list`, `str_contains` استفاده می‌کند. آزمون واقعی روی PHP 8.2.37 |
| افزونه‌ها | `pdo_mysql`, `mbstring`, `json` | `composer` لازم نیست؛ هیچ وابستگی PHP خارجی وجود ندارد |
| MariaDB | **11.4** (هدف) | ⚠ **آزمون واقعی روی 10.11.19 انجام شد؛ 11.4 آزمون نشده** |
| وب‌سرور | Apache + `mod_rewrite` یا LiteSpeed | `public/.htaccess` مسیر `/api/*` را به `index.php` می‌برد |
| HTTPS | اجباری | کوکی‌های `__Host-` بدون HTTPS تنظیم نمی‌شوند |
| تابع `mail()` | اختیاری | برای ارسال ایمیل بازیابی؛ اگر غیرفعال باشد از CLI استفاده کنید |
| Cron | لازم نیست | پاک‌سازی نشست و توکن منقضی در همان درخواست انجام می‌شود |
| Node.js | لازم نیست | فقط در زمان ساخت |

### بررسی پیش‌نیازها روی هاست

```bash
php -v
php -m | grep -E "pdo_mysql|mbstring|json"
# در phpMyAdmin یا SQL:
SELECT VERSION();
```

### محدودیت‌های php.ini مرتبط

| تنظیم | مقدار پیشنهادی | دلیل |
|---|---|---|
| `post_max_size` | حداقل ۱۲M | بدنه JSON ورود اکسل تا ۸M + سربار |
| `memory_limit` | حداقل ۱۲۸M | پردازش دسته‌ای |
| `max_execution_time` | ۱۲۰–۱۸۰ | ورود اکسل بزرگ |
| `display_errors` | `Off` | عدم افشای مسیر/خطا |
| `disable_functions` | `mail`/`move_uploaded_file` بررسی شود | بازیابی ایمیل و آپلود پیوست؛ در غیر این صورت از CLI/مسیر جایگزین استفاده کنید |
| فضای دیسک پیوست | هر فایل حداکثر ۵ MiB | `storage_path` باید خارج از `public_html` و قابل نوشتن توسط PHP باشد |

## ۲. ساختار مسیرها

```
~/                                ← خارج از public_html
├── sazacrm-private/
│   ├── src/                      ← php-backend/src (کد PHP)
│   ├── migrations/               ← SQL (فقط مدیر اجرا کند)
│   ├── bin/                      ← admin.php, issue-reset.php
│   └── config.local.php          ← تنظیمات خصوصی (هرگز در مخزن/بسته نباشد)
└── public_html/
    ├── index.html                ← خروجی استاتیک رابط
    ├── assets/                   ← فایل‌های CSS/JS/فونت
    ├── index.php                 ← php-backend/public/index.php
    └── .htaccess                 ← php-backend/public/.htaccess
```

- مسیر فایل تنظیمات خصوصی با متغیر `SAZACRM_CONFIG_PATH` تعیین می‌شود؛ پیش‌فرض `../config.local.php` نسبت به `src/`.
- `src/`, `migrations/`, `config.local.php` باید **خارج از DocumentRoot** باشند.
- مجوز فایل تنظیمات خصوصی: `600`.

## ۳. فایل تنظیمات خصوصی (فقط مقدار جایگزین)

```php
<?php
declare(strict_types=1);
return [
    'host'     => 'REPLACE_ME',          // معمولاً 'localhost' در هاست اشتراکی
    'port'     => 3306,
    'database' => 'REPLACE_ME',
    'username' => 'REPLACE_ME',
    'password' => 'REPLACE_ME',
    // بازیابی رمز (اختیاری). خالی بودن reset_mail_from یعنی ارسال ایمیل غیرفعال؛
    // در آن حالت از bin/issue-reset.php استفاده کنید.
    'reset_base_url'   => 'https://REPLACE_ME/reset-password',
    'reset_mail_from'  => '',
    // Optional: private directory for attachment uploads, outside public_html.
    // 'storage_path'   => '/home/REPLACE_ME/sazacrm-private/storage',
];
```

> این بسته **هیچ رمز، کلید یا فایل تنظیمات واقعی ندارد.** `config.example.php` فقط مقدار جایگزین دارد.

## ۴. مراحل استقرار

```bash
# ۱) پشتیبان‌گیری از دیتابیس موجود (در صورت وجود)
mariadb-dump -u <user> -p <db> > backup-pre-deploy.sql

# ۲) اعمال مهاجرت‌ها به ترتیب (فقط دستی، هیچ اجرای خودکار)
mariadb -u <user> -p <db> < migrations/001_initial.sql
mariadb -u <user> -p <db> < migrations/002_authentication.sql
mariadb -u <user> -p <db> < migrations/003_access.sql
mariadb -u <user> -p <db> < migrations/004_password_reset.sql
mariadb -u <user> -p <db> < migrations/005_case_management.sql
mariadb -u <user> -p <db> < migrations/006_rbac_activities_followups.sql

# ۳) ساخت رابط استاتیک و بسته (روی ماشین توسعه، نه روی هاست)
SAZACRM_STATIC_EXPORT=1 npm run build
python3 php-backend/package.py        # خروجی: out/saza-host.zip

# ۴) بارگذاری
#   - محتوای out/  →  public_html/
#   - src/, migrations/, bin/, config.local.php  →  sazacrm-private/ (خارج از public_html)

# ۵) ساخت حساب نخستین مدیر (فقط CLI روی سرور)
echo '<رمز قوی حداقل ۱۴ نویسه>' | php bin/admin.php admin@example.test
```

## ۵. بررسی پس از نصب

| گام | دستور/اقدام | نتیجه مورد انتظار |
|---|---|---|
| ۱ | `curl -s https://<دامنه>/api/health` | `{"ok":true}` |
| ۲ | باز کردن `https://<دامنه>/` | صفحه ورود فارسی RTL |
| ۳ | ورود با حساب مدیر | ورود موفق، داشبورد نمایش داده شود |
| ۴ | بررسی کوکی | نام کوکی `__Host-crm` و پرچم `HttpOnly; Secure; SameSite=Strict` |
| ۵ | درخواست بدون CSRF با ابزار توسعه | پاسخ `403` |
| ۶ | `curl` با `Origin` بیگانه روی درخواست نوشتن | پاسخ `403` |
| ۷ | ورود با رمز نادرست ۱۱ بار با یک ایمیل | پاسخ `429` |
| ۸ | ورود کارشناس فروش و تلاش برای `/api/reports` | پاسخ `403` |
| ۹ | ورود کارشناس فروش و باز کردن پرونده دیگران | پاسخ `404` |
| ۱۰ | `/reset-password` در مرورگر | صفحه «تعیین رمز عبور جدید» |
| ۱۱ | `php bin/issue-reset.php <ایمیل>` | چاپ لینک یک‌بارمصرف |
| ۱۲ | تغییر رمز و تلاش با نشست قبلی | پاسخ `401` |
| ۱۳ | بررسی `/api/reports` با بازه نامعتبر | پاسخ `400` |

## ۶. محدودیت‌های شناخته‌شده در استقرار

| موضوع | توصیف |
|---|---|
| MariaDB 11.4 | روی این نسخه آزمون نشده؛ رفتار `sql_mode`, `JSON`, و collation بررسی شود |
| اکسل حجیم | ورود در PHP فقط JSON و تا ۲۰۰۰ ردیف است؛ آپلود `multipart`/OpenSpout پیاده‌سازی نشده |
| قفل سراسری | همه نوشتن‌ها با `crm_data` سریال می‌شوند؛ برای کاربر همزمان زیاد بازبینی شود |
| ایمیل | بدون SMTP، بازیابی فقط با CLI ممکن است |
| `crm_settings.id` | بین نسخه PHP و Next.js متفاوت است (`main` در برابر `workspace`) |
| تقویم شمسی | دو پیاده‌سازی مستقل PHP و JS؛ ریسک اختلاف در مرز شب/ماه |

## ۷. امنیت عملیاتی

- `config.local.php` و `src/` و `migrations/` خارج از DocumentRoot.
- HTTPS و ریدایرکت اجباری از HTTP.
- هیچ رمز یا کلیدی در مخزن، ZIP یا مستندات قرار ندهید.
- پشتیبان‌گیری منظم + **آزمون بازیابی** (در این مرحله اجرا نشده است).
- بررسی امنیتی مستقل پیش از وارد کردن داده واقعی — این بسته **آماده داده واقعی نیست**.
