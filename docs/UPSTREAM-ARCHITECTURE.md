# مستندات معماری، ساختار داده و راهنمای انتقال DOT CRM

این سند مرجع کامل فنی برای **توسعه، اتصال به سامانه‌های دیگر (API / Webhook / ERP)** و **تبدیل بی‌دردسر و اصولی به پشته کلاسیک HTML + CSS + JavaScript + PHP + SQL (MySQL / MariaDB / PostgreSQL)** است.

---

## ۱. معماری کلان و نقشه فایل‌های فعلی (Next.js + PostgreSQL)

```text
├── src/
│   ├── app/
│   │   ├── layout.tsx                  # پوسته اصلی RTL، فونت Vazirmatn
│   │   ├── globals.css                 # سیستم طراحی (CSS Variables، ریسپانسیو، تقویم شمسی)
│   │   ├── page.tsx                    # مدیریت نماها، اعمال تم زنده و لایه‌های مودال
│   │   └── api/
│   │       ├── health/route.ts         # بررسی سلامت اتصال پایگاه داده
│   │       ├── workspace/route.ts      # نشست دمو، مجوزها و پیکربندی جامع مدیرعامل (config JSON)
│   │       ├── stats/route.ts          # آمار داشبورد، روند ۳۰ روزه و صف اولویت
│   │       ├── users/route.ts          # مدیریت اعضای تیم و نقش‌ها (CEO / Sales Manager / Sales Rep)
│   │       ├── uuids/route.ts          # دفتر ثبت UUID، اعتبارسنجی، تولید UUID v4 و تکمیل کد پیگیری
│   │       ├── activity/route.ts       # سوابق حسابرسی (Audit Log) با فیلتر و صفحه‌بندی
│   │       └── leads/
│   │           ├── route.ts            # فهرست فیلترپذیر چندمقداری، انتخاب همه IDها و ایجاد پرونده
│   │           ├── batch/route.ts      # عملیات گروهی (تخصیص، مرحله، اولویت، شخصیت، بایگانی/بازیابی)
│   │           ├── import/route.ts     # ورود و همگام‌سازی اکسل حجیم (Stream NDJSON + دسته‌بندی خطاها)
│   │           ├── export/route.ts     # خروجی XLSX/CSV با ستون‌های سفارشی و ستون UUID
│   │           └── [id]/
│   │               ├── route.ts        # مشاهده، ویرایش و بایگانی تک پرونده
│   │               ├── followup/route.ts # ثبت گزارش پیگیری (Idempotent با requestId)
│   │               └── comments/route.ts # گفتگوی تیمی پرونده و یادداشت زیر گزارش‌ها
│   ├── components/dot/
│   │   ├── Shell.tsx                   # نوار کناری، منوی موبایل/تبلت، جستجوی سریع و اعلان‌ها
│   │   ├── Dashboard.tsx               # نمای کلی داشبورد و نمودار روند تعاملی
│   │   ├── LeadWorkspace.tsx           # جدول پرونده‌ها، فیلتر چندگانه، انتخاب Shift/Ctrl/موس
│   │   ├── LeadDialogs.tsx             # پرونده (Dossier)، فرم ایجاد/ویرایش، گزارش ۳ مرحله‌ای و چت
│   │   ├── JalaliPicker.tsx            # تقویم تعاملی و دقیق شمسی با پیش‌تنظیم و معادل میلادی
│   │   ├── DataWorkspace.tsx           # صفحات مستقل ورود، به‌روزرسانی و خروجی اکسل
│   │   ├── Management.tsx              # گزارش‌ها، سوابق و پوسته تب‌بندی مرکز کنترل مدیرعامل
│   │   ├── SystemControls.tsx          # کنترل بخش‌ها، فرم‌ها، ستون‌ها، دیزاین و مدیریت UUID
│   │   └── ui.tsx                      # اجزای پایه رابط کاربری و هوک دریافت داده
│   ├── db/
│   │   ├── index.ts                    # اتصال Pool به PostgreSQL
│   │   ├── schema.ts                   # تعریف جداول، روابط و ایندکس‌های پایگاه داده
│   │   ├── demo.ts                     # مقداردهی اولیه محیط دمو (Idempotent)
│   │   └── seed.ts                     # اسکریپت اجرای مقداردهی اولیه
│   ├── lib/
│   │   ├── jalali.ts                   # موتور تبدیل دقیق شمسی/میلادی، سال کبیسه، نرمال‌سازی شماره
│   │   ├── server-crm.ts               # منطق مشترک سرور، کنترل دسترسی RBAC و فیلترهای SQL
│   │   └── spreadsheet.ts              # خواندن XLSX/XLS/CSV (حالت Dense برای فایل‌های حجیم)
│   └── types/crm.ts                    # قرارداد کامل تایپ‌ها، ستون‌ها و تنظیمات پیش‌فرض
```

---

## ۲. ساختار پایگاه داده و UUID (معادل کامل SQL برای MySQL / MariaDB و PostgreSQL)

### اصول طراحی شناسه یکتا (UUID)
- تمام جداول اصلی (`users`, `leads`, `followup_logs`, `lead_comments`, `import_logs`, `crm_activity`) دارای کلید اصلی **UUID v4** (`36` کاراکتر استاندارد، مثلاً `550e8400-e29b-41d4-a716-446655440000`) هستند.
- هر پرونده علاوه بر `id` (UUID یکتا و تغییرناپذیر)، دارای `tracking_code` (کد پیگیری خوانا مثل `LD-1001`) است.
- هیچ پرونده‌ای در جریان عادی کار حذف فیزیکی (`HARD DELETE`) نمی‌شود؛ بایگانی با `status = 'archived'` انجام می‌شود تا UUID، تاریخچه تماس‌ها و پیام‌ها هرگز از بین نروند.

### اسکریپت آماده SQL برای MySQL 8.0+ / MariaDB 10.6+

```sql
CREATE DATABASE IF NOT EXISTS dot_crm
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_persian_ci;
USE dot_crm;

-- ۱. جدول اعضای تیم
CREATE TABLE users (
  id          CHAR(36)     NOT NULL PRIMARY KEY,
  name        VARCHAR(120) NOT NULL,
  email       VARCHAR(200) NOT NULL UNIQUE,
  phone       VARCHAR(50)  NULL,
  password_hash VARCHAR(255) NULL, -- برای نسخه عملیاتی PHP
  role        ENUM('ceo','sales_manager','sales_rep') NOT NULL DEFAULT 'sales_rep',
  avatar      TEXT         NULL,
  status      ENUM('active','inactive') NOT NULL DEFAULT 'active',
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- ۲. جدول جامع پرونده‌های لید (۲۵ ستون اکسل + نوع شخصیت + UUID)
CREATE TABLE leads (
  id               CHAR(36)     NOT NULL PRIMARY KEY,
  tracking_code    VARCHAR(120) NULL,
  full_name        VARCHAR(255) NOT NULL DEFAULT '',
  mobile_phone     VARCHAR(40)  NULL,
  position         VARCHAR(150) NULL,
  company_name     VARCHAR(255) NULL,
  company_address  TEXT         NULL,
  landline_phone   VARCHAR(50)  NULL,
  lead_source      VARCHAR(150) NULL,
  province         VARCHAR(100) NULL,
  city             VARCHAR(100) NULL,
  project_address  TEXT         NULL,
  project_stage    VARCHAR(150) NULL,
  project_usage    VARCHAR(150) NULL,
  floors_count     VARCHAR(40)  NULL,
  units_count      VARCHAR(40)  NULL,
  area_sqm         VARCHAR(60)  NULL,
  needed_product   TEXT         NULL,
  payment_terms    TEXT         NULL,
  contact_stage    VARCHAR(150) NULL,
  priority         VARCHAR(60)  NULL,
  description      TEXT         NULL,
  next_action      TEXT         NULL,
  next_action_date CHAR(10)     NULL, -- قالب استاندارد شمسی YYYY/MM/DD (لاتین)
  notes            TEXT         NULL,
  lost_reason      TEXT         NULL,
  account_type     VARCHAR(20)  NULL, -- 'حقیقی' | 'حقوقی'
  assigned_to      CHAR(36)     NULL,
  status           ENUM('active','won','lost','archived') NOT NULL DEFAULT 'active',
  created_at       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_leads_assignee FOREIGN KEY (assigned_to) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_leads_tracking (tracking_code),
  INDEX idx_leads_mobile   (mobile_phone),
  INDEX idx_leads_assigned (assigned_to),
  INDEX idx_leads_stage    (contact_stage),
  INDEX idx_leads_priority (priority),
  INDEX idx_leads_entity   (account_type),
  INDEX idx_leads_due      (next_action_date),
  INDEX idx_leads_recent   (updated_at, id)
) ENGINE=InnoDB;

-- ۳. جدول تاریخچه گزارش‌های تماس و پیگیری
CREATE TABLE followup_logs (
  id               CHAR(36)     NOT NULL PRIMARY KEY,
  lead_id          CHAR(36)     NOT NULL,
  user_id          CHAR(36)     NULL,
  call_outcome     VARCHAR(150) NOT NULL,
  stage_at_time    VARCHAR(150) NULL,
  notes            TEXT         NULL,
  next_action      TEXT         NULL,
  next_action_date CHAR(10)     NULL,
  created_at       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_followups_lead FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE,
  CONSTRAINT fk_followups_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_followups_lead    (lead_id, created_at),
  INDEX idx_followups_user    (user_id),
  INDEX idx_followups_created (created_at)
) ENGINE=InnoDB;

-- ۴. جدول گفتگوی تیمی پرونده و یادداشت روی گزارش‌ها
CREATE TABLE lead_comments (
  id         CHAR(36) NOT NULL PRIMARY KEY,
  lead_id    CHAR(36) NOT NULL,
  user_id    CHAR(36) NULL,
  report_id  CHAR(36) NULL, -- اگر NULL باشد پیام عمومی پرونده و اگر مقدار داشته باشد یادداشت روی گزارش است
  body       TEXT     NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_comments_lead FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE,
  CONSTRAINT fk_comments_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_comments_lead   (lead_id, created_at),
  INDEX idx_comments_report (report_id)
) ENGINE=InnoDB;

-- ۵. جدول تنظیمات متمرکز مدیرعامل (بخش‌ها، فرم‌ها، ستون‌ها، دیزاین و اکسل)
CREATE TABLE crm_settings (
  id                    VARCHAR(40) NOT NULL PRIMARY KEY,
  manager_can_import    TINYINT(1)  NOT NULL DEFAULT 1,
  manager_can_sync      TINYINT(1)  NOT NULL DEFAULT 1,
  manager_can_export    TINYINT(1)  NOT NULL DEFAULT 1,
  manager_can_archive   TINYINT(1)  NOT NULL DEFAULT 0,
  require_followup_date TINYINT(1)  NOT NULL DEFAULT 0,
  config                JSON        NULL
) ENGINE=InnoDB;

-- ۶. جدول سوابق عملیات (Audit Trail)
CREATE TABLE crm_activity (
  id         CHAR(36)     NOT NULL PRIMARY KEY,
  kind       VARCHAR(60)  NOT NULL,
  label      VARCHAR(200) NOT NULL,
  detail     TEXT         NULL,
  actor_id   CHAR(36)     NULL,
  lead_id    CHAR(36)     NULL,
  meta       JSON         NULL,
  created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_activity_actor FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_activity_lead  FOREIGN KEY (lead_id)  REFERENCES leads(id) ON DELETE SET NULL,
  INDEX idx_activity_recent (created_at, id),
  INDEX idx_activity_kind   (kind)
) ENGINE=InnoDB;

-- ۷. جدول تاریخچه ورود فایل‌های اکسل
CREATE TABLE import_logs (
  id             CHAR(36)     NOT NULL PRIMARY KEY,
  filename       VARCHAR(255) NOT NULL,
  total_rows     INT          NOT NULL DEFAULT 0,
  inserted_count INT          NOT NULL DEFAULT 0,
  updated_count  INT          NOT NULL DEFAULT 0,
  error_count    INT          NOT NULL DEFAULT 0,
  imported_by    CHAR(36)     NULL,
  created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_import_user FOREIGN KEY (imported_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;
```

---

## ۳. قرارداد کامل APIها (REST Specification)

تمامی Endpointها خروجی JSON با کدهای وضعیت استاندارد (`200`, `201`, `400`, `401`, `403`, `404`, `409`, `413`, `500`) برمی‌گردانند.

| مسیر (Endpoint) | متد | نقش مجاز | کاربرد و پارامترها |
|---|---|---|---|
| `/api/health` | `GET` | عمومی | سلامت اتصال دیتابیس (`{ ok: true }`) |
| `/api/workspace` | `GET` | همه | دریافت پروفایل فعال، مجوزها و `settings.config` |
| `/api/workspace` | `POST` | دمو | تغییر پروفایل فعال دمو (`{ profileId }`) |
| `/api/workspace` | `PATCH` | `ceo` | ذخیره مجوزها یا پیکربندی (`design`, `modules`, `forms`, `columns`, `excel`) یا `resetConfig: true` |
| `/api/stats` | `GET` | همه | خلاصه KPIها، توزیع مراحل، سری ۳۰ روزه پیگیری و صف اولویت |
| `/api/leads` | `GET` | همه | فهرست با فیلترهای چندمقداری (`search`, `scope`, `queue`, `stage`, `priority`, `accountType`, `assignedTo`, `page`, `limit`, `select=ids`) |
| `/api/leads` | `POST` | `ceo`, `sales_manager` | ایجاد پرونده جدید (پشتیبانی از تولید خودکار کد با پیشوند و UUID دستی در صورت فعال‌سازی) |
| `/api/leads/[id]` | `GET` / `PUT` / `DELETE` | حسب دسترسی | مشاهده + تاریخچه، ویرایش با کنترل همزمانی (`version`)، بایگانی ایمن |
| `/api/leads/[id]/followup` | `POST` | حسب دسترسی | ثبت گزارش پیگیری (Idempotent با `requestId`) و همگام‌سازی خودکار وضعیت و موعد پرونده |
| `/api/leads/[id]/comments` | `GET` / `POST` | حسب دسترسی | دریافت و ارسال پیام چت پرونده یا یادداشت روی گزارش خاص (`reportId`) |
| `/api/leads/batch` | `POST` | `ceo`, `sales_manager` | تغییر گروهی (`assign`, `stage`, `priority`, `entity`, `archive`, `restore`) روی `ids` یا کل `filters` |
| `/api/leads/import` | `POST` | حسب مجوز | `action=preview` یا `action=commit` (پاسخ جریانی `application/x-ndjson` برای پیشرفت زنده و گزارش دسته‌بندی دلایل ردشدن) |
| `/api/leads/export` | `GET` | حسب مجوز | دانلود قالب (`template=true`)، پیش‌شمارش (`preview=true`)، یا خروجی `xlsx` / `csv` با ستون‌های سفارشی + UUID |
| `/api/users` | `GET` / `POST` / `PATCH` | مدیران / `ceo` | مشاهده عملکرد اعضا و ایجاد/ویرایش/غیرفعال‌سازی عضو |
| `/api/uuids` | `GET` / `POST` | `ceo` | دفتر ثبت UUIDها، اعتبارسنجی (`validate`)، تولید دسته‌ای (`generate`)، تکمیل کدهای خالی (`backfill_tracking`) و ویرایش کد (`reassign_tracking`) |
| `/api/activity` | `GET` | مدیران | تاریخچه حسابرسی عملیات با فیلتر نوع (`lead`, `report`, `excel`, `admin`) |

---

## ۴. ساختار JSON تنظیمات مدیرعامل (`crm_settings.config`)

این شیء در دیتابیس ذخیره می‌شود و تمام بخش‌های UI و API رفتار خود را از آن می‌خوانند:

```json
{
  "design": {
    "brandName": "DOT CRM",
    "brandSubtitle": "مدیریت ارتباط با مشتریان",
    "theme": "violet",
    "density": "normal",
    "radius": "normal"
  },
  "modules": {
    "welcomeBanner": true,
    "metrics": true,
    "trendChart": true,
    "priorityQueue": true,
    "recentLeads": true,
    "dossierChat": true,
    "reportComments": true,
    "excelSheetView": true
  },
  "forms": {
    "contactStages": ["تماس اولیه", "نیازسنجی شده", "صدور پیش‌فاکتور", "مذاکره و چانه‌زنی", "جلسه حضوری", "تایید نهایی و عقد قرارداد", "از دست رفته"],
    "priorities": ["فوری", "بالا", "متوسط", "پایین"],
    "callOutcomes": ["پاسخ داد و مذاکره شد", "عدم پاسخ", "خط اشغال بود", "ارسال پیام یا کاتالوگ", "جلسه هماهنگ شد", "پیش‌فاکتور ارسال شد", "عقد قرارداد", "عدم تمایل به همکاری"],
    "projectStages": ["گودبرداری و خاکبرداری", "فونداسیون", "اسکلت و سقف", "سفت کاری", "تاسیسات", "نازک کاری", "نما و محوطه سازی", "پایان کار"],
    "projectUsages": ["مسکونی", "مسکونی لوکس", "تجاری - اداری", "ویلایی", "صنعتی", "پزشکی و خدماتی", "مختلط"],
    "quickActions": ["تماس مجدد", "ارسال پیش‌فاکتور", "هماهنگی جلسه", "ارسال نمونه", "ارسال کاتالوگ"]
  },
  "columns": {
    "hidden": [],
    "labels": {},
    "required": [],
    "excelOrder": ["trackingCode", "fullName", "mobilePhone", "position", "companyName", "companyAddress", "landlinePhone", "leadSource", "province", "city", "projectAddress", "projectStage", "projectUsage", "floorsCount", "unitsCount", "areaSqm", "neededProduct", "paymentTerms", "contactStage", "priority", "description", "nextAction", "nextActionDate", "notes", "lostReason", "accountType"]
  },
  "excel": {
    "trackingPrefix": "LD-",
    "defaultPolicy": "apply",
    "autoGenerateTracking": true,
    "allowCustomUuidOnCreate": false,
    "matchPriority": ["uuid", "trackingCode", "mobilePhone"]
  }
}
```

---

## ۵. نقشه راه و فرآیند اصولی تبدیل به HTML + CSS + JavaScript + PHP + SQL

از آنجا که لایه رابط کاربری این سامانه با **CSS خالص و متغیرهای استاندارد (`globals.css`)** و لایه سرور با **REST JSON API مستقل** نوشته شده است، مهاجرت به PHP + MySQL بدون نیاز به بازنویسی منطق کسب‌وکار انجام می‌شود.

### گام ۱: ساختار پیشنهادی پوشه‌های پروژه PHP

```text
dot-crm-php/
├── public/
│   ├── index.php                 # صفحه اصلی HTML (پوسته SPA سبک)
│   ├── api.php                   # روتر مرکزی REST API
│   ├── assets/
│   │   ├── css/app.css           # انتقال مستقیم src/app/globals.css + فونت Vazirmatn
│   │   ├── js/
│   │   │   ├── api.js            # wrapper روی fetch() + مدیریت خطا و Toast
│   │   │   ├── jalali.js         # انتقال مستقیم توابع src/lib/jalali.ts و JalaliPicker
│   │   │   ├── state.js          # وضعیت سراسری (session, config, filters, selection)
│   │   │   ├── views/
│   │   │   │   ├── dashboard.js
│   │   │   │   ├── leads.js      # جدول، انتخاب Shift/Ctrl/Drag و فیلتر چندگانه
│   │   │   │   ├── dossier.js    # پرونده، تاریخچه تماس و چت تیمی
│   │   │   │   ├── excel.js      # ورود، به‌روزرسانی (Stream/Polling) و خروجی
│   │   │   │   └── control.js    # ۶ تب مرکز کنترل مدیرعامل
│   │   │   └── app.js            # نقطه‌شروع، Hash Router و اعمال CSS Variables تم
│   │   └── images/dot-analytics.jpg
├── src/
│   ├── config/db.php             # اتصال PDO با UTF8MB4 و Exception Mode
│   ├── core/
│   │   ├── Auth.php              # Session + password_verify + CSRF Token + RBAC
│   │   ├── Uuid.php              # تولید UUID v4 استاندارد با random_bytes(16)
│   │   ├── Jalali.php            # اعتبارسنجی تاریخ شمسی سمت سرور
│   │   └── Response.php          # خروجی استاندارد JSON و خطاها
│   ├── services/
│   │   ├── LeadService.php       # منطق فیلتر چندگانه، نوع شخصیت و عملیات گروهی
│   │   ├── ExcelService.php      # پردازش جریانی اکسل با OpenSpout (برای بالای ۱۰۰ هزار ردیف)
│   │   └── SettingsService.php   # خواندن و ذخیره crm_settings.config
│   └── controllers/              # هر فایل معادل یک route.ts در Next.js
├── sql/schema.sql                # فایل SQL بخش ۲ همین مستند
└── composer.json                 # وابستگی: openspout/openspout (سبک و سریع برای اکسل حجیم)
```

### گام ۲: تولید UUID v4 استاندارد در PHP (بدون نیاز به کتابخانه خارجی)

```php
<?php
declare(strict_types=1);

final class Uuid
{
    public static function v4(): string
    {
        $data = random_bytes(16);
        $data[6] = chr((ord($data[6]) & 0x0f) | 0x40); // Version 4
        $data[8] = chr((ord($data[8]) & 0x3f) | 0x80); // Variant RFC 4122
        return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($data), 4));
    }

    public static function isValid(?string $value): bool
    {
        return is_string($value)
            && (bool) preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i', $value);
    }
}
```

### گام ۳: اتصال امن PDO و تراکنش دسته‌ای در PHP

```php
<?php
declare(strict_types=1);

function getPdo(): PDO
{
    static $pdo = null;
    if ($pdo === null) {
        $dsn = sprintf(
            'mysql:host=%s;dbname=%s;charset=utf8mb4',
            getenv('DB_HOST') ?: '127.0.0.1',
            getenv('DB_NAME') ?: 'dot_crm'
        );
        $pdo = new PDO($dsn, getenv('DB_USER') ?: 'root', getenv('DB_PASS') ?: '', [
            PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES   => false,
        ]);
    }
    return $pdo;
}
```

### گام ۴: پردازش اکسل بالای ۱۰۰٬۰۰۰ ردیف در PHP (بدون خطای Memory Limit)

برای فایل‌های حجیم اکسل در PHP **از PhpSpreadsheet برای خواندن کل فایل در رم استفاده نکنید**؛ به جای آن از **OpenSpout** (`composer require openspout/openspout`) استفاده کنید که فایل را سطر به سطر استریم می‌کند:

1. فایل آپلودی را در `storage/tmp/` ذخیره و نوع MIME و حجم (سقف ۴۰ مگابایت) را بررسی کنید.
2. با `OpenSpout\Reader\XLSX\Reader` یا `CSV\Reader` فقط **برگه اول** را سطر به سطر بخوانید.
3. هر `500` سطر را در یک آرایه (`$chunk`) جمع کرده و داخل یک تراکنش `PDO::beginTransaction()` پردازش کنید:
   - تطبیق با یک کوئری `SELECT ... WHERE id IN (...) OR tracking_code IN (...) OR mobile_phone IN (...) FOR UPDATE`
   - تشخیص خودکار `account_type`: اگر `company_name` غیرخالی باشد `'حقوقی'` وگرنه `'حقیقی'`
   - درج دسته‌ای با یک `INSERT INTO leads (...) VALUES (...), (...)`
   - ثبت دلیل رد شدن ردیف‌ها با همان ۶ دسته استاندارد (`invalid`, `duplicate`, `conflict`, `archived`, `missing`, `empty`)
4. در خروجی فایل‌های حجیم (`CSV` یا `XLSX`) نیز از `OpenSpout\Writer` همراه با `Cursor Pagination` (`WHERE id > :last_id ORDER BY id ASC LIMIT 2000`) استفاده کنید تا حافظه ثابت زیر ۳۲ مگابایت بماند.

### گام ۵: انتقال فرانت‌اند به HTML / CSS / Vanilla JS

- **CSS:** فایل `src/app/globals.css` تقریباً بدون تغییر در `public/assets/css/app.css` قابل استفاده است (فقط خط `@import "tailwindcss";` حذف شود و فونت `Vazirmatn` محلی از `public/assets/fonts/` لود گردد).
- **تقویم شمسی:** تمام توابع `src/lib/jalali.ts` مبتنی بر `Intl.DateTimeFormat('en-US-u-ca-persian-nu-latn')` استاندارد مرورگرهاست و بدون هیچ وابستگی npm مستقیماً در Vanilla JS کار می‌کند.
- **اعمال تم زنده:** پس از دریافت `GET /api/workspace`، دقیقاً همین متغیرها را روی `document.documentElement.style` ست کنید:
  `--purple`, `--purple-dark`, `--purple-light`, `--banner-from`, `--banner-to` و ویژگی‌های `data-density` و `data-radius`.
- **انتخاب گروهی (Shift / Ctrl / Drag):** همان منطق `anchor`, `sweep` و `selectedIds` را با `Event Delegation` روی `<tbody>` پیاده‌سازی کنید.

### گام ۶: چک‌لیست امنیتی پیش از استقرار عملیاتی (Production)

- [ ] جایگزینی سوییچ پروفایل دمو با ورود واقعی (`password_hash(..., PASSWORD_ARGON2ID)` و `session_regenerate_id(true)`).
- [ ] تنظیم کوکی نشست با `HttpOnly`, `Secure`, `SameSite=Lax` و بررسی توکن `CSRF` در تمام درخواست‌های `POST / PUT / PATCH / DELETE`.
- [ ] فعال‌سازی محدودیت نرخ درخواست (Rate Limiting) روی مسیرهای ورود و آپلود فایل.
- [ ] جلوگیری از CSV Injection (در فایل `src/lib/spreadsheet.ts` تابع `csvCell` پیاده‌سازی شده است؛ دقیقاً در PHP تکرار شود).
- [ ] تنظیم `upload_max_filesize = 50M`، `post_max_size = 52M` و `max_execution_time = 180` در `php.ini` برای پردازش اکسل‌های بالای ۱۰۰ هزار رکورد.
- [ ] پشتیبان‌گیری روزانه خودکار از پایگاه داده (`mysqldump` / `pg_dump`).
