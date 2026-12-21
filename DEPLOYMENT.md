# استقرار آزمایشی روی DirectAdmin — RC1
این راهنما جایگزین دستورهای میزبانی نسخه ورودی است. هدف: دامنه یا زیردامنه اختصاصی با ریشه `/`؛ نه پوشه فرعی. Node.js فقط برای ساخت محلی است. روی هاست npm، Next server، PostgreSQL و Drizzle اجرا نکنید.

## قبل از نصب از مدیر هاست بپرسید
نسخه دقیق PHP وب و CLI (مبنای آزمون 8.2.32؛ نسخه پشتیبانی‌شده و به‌روز لازم است)، PDO و pdo_mysql، mbstring، fileinfo، json، hash، openssl، امکان اجرای CLI خصوصی، MariaDB 11.4 و InnoDB، مسیر DocumentRoot، محدودیت open_basedir برای پوشه هم‌سطح، امکان نوشتن storage، SSL و ارسال ایمیل را تأیید کنید. Apache 2.4 با mod_rewrite، AllowOverride FileInfo و Indexes و پشتیبانی END لازم است؛ LiteSpeed را جدا تست کنید. در Nginx خالص مدیر باید معادل قواعد را تنظیم کند. HTTPS باید در PHP مقدار on داشته باشد. هدایت اجباری HTTPS و عدم فهرست‌گذاری پوشه‌ها را در پنل فعال کنید. post_max_size=16M، upload_max_filesize=10M، display_errors=Off، log_errors=On و سقف متناسب وب‌سرور را بررسی کنید. سقف خود برنامه ۵ MiB پیوست و ۸ MiB JSON است.

## مراحل
1. قبل از تغییر از فایل‌ها، تنظیمات، پیوست‌ها و دیتابیس نسخه پشتیبان بگیرید و روی کپی بازیابی کنید. دامنه تست را از عموم محدود کنید. برای دیتابیس از بسته جداگانه طبق DATABASE-GUIDE.md استفاده کنید.
2. ZIP را خارج از وب باز کنید. فقط محتوای public_html شامل .htaccess و _next را در ریشه اختصاصی وب و crm-private را کنار آن بگذارید؛ index.php از dirname(__DIR__) استفاده می‌کند. در DirectAdmin مسیر واقعی دامنه را بررسی کنید، نه لینک home. فایل خصوصی یا ZIP و SQL را وارد وب نکنید. اگر این چیدمان ممکن نیست توقف کنید. روی فایل‌های فعال extract نکنید.
3. در crm-private از config.example.php یک config.local.php بسازید؛ دسترسی فقط به کاربر PHP و مالک (مثلاً ۶۰۰)، storage خصوصی قابل نوشتن (مثلاً ۷۰۰)، نه ۷۷۷. host، port، نام کامل DB و کاربر با پیشوند پنل و رمز محلی را وارد کنید. کاربر اجرا فقط SELECT/INSERT/UPDATE/DELETE روی همین DB. allowed_hosts شامل نام دقیق دامنه بدون طرح یا مسیر، base_path خالی، reset_base_url برابر https://دامنه/reset-password، reset_mail_from فقط با ایمیل تأییدشده. در صورت غیرفعال بودن ایمیل، bin/issue-reset.php را از CLI خصوصی با آرگومان ایمیل اجرا و لینک را محرمانه تحویل دهید. مسیر SAZACRM_CONFIG_PATH قدیمی را بررسی کنید.
   اگر تنظیمات نسخه قبلی در پوشه خصوصی دامنه کنار `crm-private` قرار دارد، برنامه آن را نیز می‌خواند؛ تنظیمات داخل `crm-private` اولویت دارد. اگر `SAZACRM_CONFIG_PATH` تنظیم شده باشد فقط همان مسیر استفاده می‌شود و نبود آن خطای 503 می‌دهد. فایل باید خارج از `public_html` و قابل خواندن برای PHP باشد؛ رمز را در چت یا فایل‌های عمومی قرار ندهید.
4. فقط در نصب تازه و جدول users خالی، در crm-private با Bash خصوصی اجرا کنید (رمز یکتا ۱۴ تا ۷۲ بایت، ایمیل را جایگزین کنید):
```bash
read -rs -p 'Admin password: ' pw; echo
printf '%s' "$pw" | php bin/admin.php admin@example.invalid
unset pw
```
برای ایمیل موجود این فرمان رمز را تغییر می‌دهد. بدون ترمینال، از مدیر اجرای خصوصی CLI بخواهید؛ اسکریپت وب نسازید.
5. در مرورگر GET /api/health باید JSON با ok:true، /api/workspace قبل ورود 401، / و /reset-password صفحه فارسی بدون خطای دارایی باشند. نبود دسترسی وب به تنظیمات و storage، کوکی Secure/HttpOnly نشست، ورود، خروج، انقضای لینک، ایجاد و ویرایش پرونده، پیوست، جداسازی دو تیم، گزارش، Excel آزمایشی و نمایش موبایل را بررسی کنید. health به تنهایی معیار سلامت کل طرح نیست. پاسخ HTML به API معمولاً ناشی از rewrite و 403 ناشی از HTTPS، Host، Origin یا CSRF است. لاگ خصوصی را بررسی کنید.
6. برای زیرپوشه از همین ZIP استفاده نکنید: ساخت مجدد با NEXT_PUBLIC_CRM_BASE_PATH=/crm، base_path همسان، اصلاح مسیر bootstrap خصوصی و لینک بازیابی و تست rewrite لازم است. یک نصب در هر میزبان توصیه می‌شود.
