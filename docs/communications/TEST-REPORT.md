# گزارش آزمون — مرکز ارتباطات

آزمون‌ها در کپی کاری روی درایو F از `main` و کامیت پایهٔ `4b1f10061bb3571853527a8e692003d48c616216` انجام شده‌اند؛ فایل‌های ماژول روی همان کپی ادغام شده‌اند. فایل‌های PHP، SQL و تنظیمات واقعی هاست تغییر داده نشده‌اند.

## نتایج

| آزمون | دستور/روش | نتیجه |
|---|---|---|
| نصب وابستگی‌ها | `npm ci --cache F:\SAZA-CRM-Workspace\npm-cache --no-audit --fund=false` | موفق؛ ۳۹۳ بسته اضافه شد |
| lint پروژه | `npm run lint` | موفق، exit 0 |
| TypeScript | `npm run typecheck` | موفق، exit 0 |
| منطق ماژول | `node --import tsx --test tests/communications.logic.test.ts` | ۲۶/۲۶ موفق |
| رندر ماژول | `node --import tsx --test tests/communications.render.test.tsx` | ۱۳/۱۳ موفق |
| تست رگرسیون گزارش | `node --import tsx --test tests/reports-lib.test.ts` | ۹/۹ موفق |
| ساخت استاتیک PHP | `SAZACRM_STATIC_EXPORT=1 npm run build -- --webpack` | موفق؛ مسیرهای `/`، `/_not-found`، `/icon.svg` و `/reset-password` تولید شدند |
| بررسی whitespace | `git diff --check` | موفق |
| lint نحو فایل‌های PHP موجود | `php -l php-backend/src/sms.php` و `php -l php-backend/src/crm.php` | هر دو موفق؛ این فایل‌ها در این تغییر ویرایش نشدند |

## آزمون‌های اجرا‌نشده

- اجرای یکپارچهٔ API روی PHP + MariaDB 11.4 در این محیط انجام نشد؛ این بسته هیچ کد PHP یا migration جدیدی ندارد.
- آزمون تعاملی مرورگر روی سایت زنده، و آزمون واقعی `sms:` و `tel:` روی Android/iOS انجام نشد.
- نصب، ارتقا و بازگشت روی DirectAdmin انجام نشد.
- دسترس‌پذیری با صفحه‌خوان جداگانه بررسی نشد.

گزارش آزمون داخل ZIP ورودی مربوط به demo جداگانهٔ همان ZIP است و به‌عنوان آزمون سایت یا هاست SAZA CRM محسوب نشده است. هیچ ادعای «بدون باگ» یا «نصب‌شده روی هاست» مطرح نمی‌شود.
