# سازا CRM / DOT CRM — کاندید ادغام RC1

ابتدا RELEASE-NOTES.md، DEPLOYMENT.md و DATABASE-GUIDE.md را بخوانید. مستندات docs/input مربوط به ZIP اولیه است. نتایج این بازبینی در TEST-REPORT.md است.

این بسته تجمیعی بر پایه مخزن `Narimanjb3/advanced-lead-management-system` (شاخه `main`، commit
`aacdc3dc73b488bd519f1014d89955d8080ea0a8`) ساخته شده است و تمامی قابلیت‌های مراحل ۱ تا ۴ را
به‌صورت افزودنی و با حفظ کامل رفتار و ظاهر موجود شامل می‌شود.

## قابلیت‌های تکمیل‌شده (متصل و آزمون‌شده روی PHP + MariaDB)

1. **احراز هویت و بازیابی رمز (مرحله ۲):** ورود/خروج/`/api/auth/me`، کوکی `__Host-crm` + CSRF + Origin، محدودیت نرخ، بازیابی رمز با توکن یک‌بارمصرف و ابطال نشست‌ها، و ابزار CLI `bin/issue-reset.php`.
2. **پرونده کامل، پیوست‌ها، نماها و عملیات گروهی (مرحله ۳):** برچسب و فیلدهای سفارشی، آپلود/دانلود/حذف پیوست با کنترل دامنه، تاریخچه تغییرات، نماهای ذخیره‌شده شخصی/مشترک، عملیات گروهی کنترل‌شده `/api/leads/bulk` (پیش‌نمایش `dryRun`، Savepoint برای شکست جزئی، Idempotency)، و هشدار خروج از فرم ذخیره‌نشده.
3. **کاربران، تیم‌ها، نقش‌های چهارگانه و نقش سفارشی (مرحله ۴):** پشتیبانی کامل از `system_admin`، `general_manager`، `sales_manager`، `sales_rep` (به‌همراه `ceo` برای سازگاری)، نقش‌های سفارشی `custom_*`، تیم‌ها و واحدها، محدوده داده سمت سرور (`self | team | unit | all`)، **غیرفعال‌سازی امن با انتقال پرونده‌ها و پیگیری‌ها** و ممیزی تغییرات دسترسی (`user_access_audit`).
4. **فعالیت‌های فردی و گزارش روزانه (مرحله ۴):** ثبت و ویرایش فعالیت‌های فردی (تماس، پیام، جلسه، یادداشت، پیگیری، مذاکره) متصل به پرونده لید با تاریخچه ویرایش، و گزارش روزانه با تفکیک صریح **«گزارش ثبت‌شده توسط شخص»** از **«آمار محاسبه‌شده از فعالیت‌ها»**.
5. **پیگیری‌های ساختاری (مرحله ۴):** کارتابل پیگیری‌های من، امروز، آینده، معوق و تیم؛ تکمیل با پیگیری زنجیره‌ای، لغو و انتقال با دلیل اجباری و `followup_history`؛ جلوگیری از تکرار با `dedupe_key`؛ اعتبارسنجی تاریخ شمسی تهران.
6. **گزارش‌های دقیق فردی و مدیریتی (مرحله ۴):** `/api/reports/personal` و `/api/reports/management` با تفکیک فرد/تیم، وضعیت پیگیری‌ها، فعالیت‌ها، `avgFirstFollowup` (بدون تولید عدد ساختگی در نبود داده)، شاخص کیفیت داده، جزئیات پشت اعداد و خروجی RTL `.xlsx` و UTF-8 BOM `.csv` با خنثی‌سازی فرمول.
7. **اکسل یکپارچه (مرحله ۴):** `/api/excel/preview` و `/api/excel/commit` برای ورود هماهنگ لید + مسئول + پیگیری، تشخیص مسئول مبهم به `needs_review`، کنترل مجوز تخصیص، پیش‌نمایش اثر بر گزارش‌ها، حفظ صفر ابتدایی و deduplication پیگیری‌ها در بارگذاری مجدد.

## نصب، اجرا و آزمون

### ۱) توسعه رابط (Next.js)
```bash
npm ci
cp .env.example .env       # تنظیم DATABASE_URL فقط برای دیتابیس توسعه
npm run dev
```

### ۲) بررسی نوع‌ها، لینت، ساخت و آزمون‌های TypeScript
```bash
npx next typegen
npm exec tsc -- --noEmit --pretty false
npx eslint .
npm run build
node --import tsx --test tests/reports-lib.test.ts tests/stage4-excel-reports.test.ts
node --test tests/production-safety.test.mjs
```

### ۳) بک‌اند PHP / MariaDB (هاست اشتراکی بدون Node دائمی)
```bash
# این حلقه فقط برای دیتابیس کاملاً خالی است؛ برای ارتقا DATABASE-GUIDE.md را بخوانید
for f in php-backend/migrations/00*.sql; do
  mysql -u "$DB_USER" -p "$DB_NAME" < "$f" || break
done

# ساخت رابط استاتیک برای PHP
SAZACRM_STATIC_EXPORT=1 npm run build -- --webpack
python3 php-backend/package.py
```

### ۴) آزمون‌های یکپارچه PHP (فقط روی دیتابیس آزمایشی `crm_check`)
```bash
export SAZACRM_TEST_DB_PASSWORD='<رمز دیتابیس آزمایشی>'
export SAZACRM_TEST_DB_USER='<کاربر دیتابیس آزمایشی>'
export SAZACRM_TEST_PORT=3306
node php-backend/tests/api.mjs
node --test php-backend/tests/recovery_reports.mjs
node --test php-backend/tests/main-paths.mjs
node --test php-backend/tests/case_management.mjs
node --test php-backend/tests/stage4_suite.mjs
```

## فهرست مستندات بسته

`README.md` · `INTEGRATION.md` · `ARCHITECTURE.md` · `API-CONTRACT.md` · `DATABASE.md` ·
`ROLES-PERMISSIONS.md` · `REPORTING.md` · `FOLLOW-UP-WORKFLOW.md` · `EXCEL-WORKFLOW.md` ·
`TEST-REPORT.md` · `CHANGELOG.md` · `DEPLOYMENT.md` · نمونه‌های بدون داده واقعی در `samples/`

## صراحت درباره محدودیت‌ها

- آزمون محلی این بازبینی روی MariaDB 11.4.14 انجام شد؛ تکرار روی استیجینگ میزبان لازم است.
- **ارسال ایمیل بازیابی** و **یادآوری خودکار پیگیری** نیازمند SMTP و Cron واقعی روی هاست اشتراکی هستند (در UI شبیه‌سازی نشده‌اند).
- فایل‌های حجیم اکسل بالای ۲۰۰۰ ردیف در PHP فعلاً نیازمند تقسیم دسته‌ای سمت کلاینت یا پیاده‌سازی OpenSpout در مرحله بعدی هستند.
- این بسته ادعای نبود کامل باگ یا امنیت قطعی ندارد؛ بررسی امنیتی مستقل و آزمون بازیابی پشتیبان پیش از داده واقعی الزامی است.
