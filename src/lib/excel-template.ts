// Sample Excel template generator. All sample people/companies are synthetic.
// Phone/tracking/code cells are explicitly written as text so leading zeroes are preserved.
import * as XLSX from "@e965/xlsx";
import { exportColumns } from "@/types/crm";

const headers = exportColumns.map(([, label]) => label);

const sampleRows: string[][] = [
  ["001001", "نمونه آزمایشی اول", "09120000001", "کارشناس خرید", "شرکت نمونه اول", "تهران، خیابان نمونه", "02100000001", "تبلیغات", "تهران", "تهران", "آدرس پروژه نمونه", "اسکلت و سقف", "مسکونی", "4", "8", "180", "درب و پنجره", "نقد و اقساط", "تماس اولیه", "متوسط", "این ردیف کاملاً ساختگی است.", "تماس مجدد", "1405/02/15", "بدون اطلاعات واقعی", "", "حقیقی"],
  ["001002", "نمونه آزمایشی دوم", "09120000002", "مدیر پروژه", "شرکت نمونه دوم", "اصفهان، خیابان آزمایش", "03100000002", "معرفی مشتری", "اصفهان", "اصفهان", "پروژه نمونه دوم", "نازک کاری", "تجاری - اداری", "6", "12", "420", "سیستم سرمایش", "توافقی", "نیازسنجی شده", "بالا", "ردیف دوم داده آزمایشی است.", "ارسال پیش‌فاکتور", "1405/03/01", "شماره و کد با صفر ابتدایی به‌صورت متن", "", "حقوقی"],
];

const guideRows: string[][] = [
  ["ستون", "الزام", "راهنما / مقادیر مجاز"],
  ["کد پیگیری", "اختیاری؛ برای به‌روزرسانی کلید مطمئن", "متنی؛ صفر ابتدایی حفظ می‌شود، مثال 001001"],
  ["نام و نام خانوادگی", "اجباری در ایجاد", "حداقل یکی از فیلدهای پرونده باید پر باشد."],
  ["تلفن همراه", "برای تطبیق یکتا توصیه می‌شود", "۱۱ رقم با 09؛ ارقام فارسی/عربی و پیش‌شماره 98/0098 نرمال می‌شوند."],
  ["مرحله ارتباط", "اختیاری", "تماس اولیه، نیازسنجی شده، صدور پیش‌فاکتور، مذاکره و چانه‌زنی، جلسه حضوری، تایید نهایی و عقد قرارداد، از دست رفته"],
  ["اولویت", "اختیاری", "فوری، بالا، متوسط، پایین"],
  ["نوع شخصیت", "اختیاری", "حقیقی یا حقوقی؛ اگر خالی باشد و نام شرکت باشد، حقوقی تشخیص داده می‌شود."],
  ["تاریخ اقدام بعدی", "اختیاری", "قالب شمسی 1405/02/15 (YYYY/MM/DD با ارقام لاتین یا فارسی)"],
  ["تاریخ ایجاد/میلادی", "در فایل ورودی استفاده نمی‌شود", "تاریخ‌های سیستمی به UTC ذخیره و در رابط شمسی نمایش داده می‌شوند."],
  ["شناسه UUID", "فقط برای به‌روزرسانی دقیق", "در خروجی اکسل وجود دارد؛ در قالب تازه لازم نیست."],
];

export function sampleWorkbookBlob(): Blob {
  const worksheet = XLSX.utils.aoa_to_sheet([headers, ...sampleRows]);
  // Force text cells for identifiers and phone numbers.
  for (const row of [1, 2]) {
    for (const col of [0, 2, 6]) {
      const address = XLSX.utils.encode_cell({ r: row, c: col });
      const cell = worksheet[address];
      if (cell) { cell.t = "s"; cell.z = "@"; }
    }
  }
  worksheet["!cols"] = headers.map((header, index) => ({ wch: Math.max(12, Math.min(34, header.length + 6 + (index === 20 ? 20 : 0))) }));
  const guide = XLSX.utils.aoa_to_sheet(guideRows);
  guide["!cols"] = [{ wch: 24 }, { wch: 28 }, { wch: 90 }];
  const book = XLSX.utils.book_new();
  book.Workbook = { Views: [{ RTL: true }] };
  XLSX.utils.book_append_sheet(book, worksheet, "سرنخ‌ها");
  XLSX.utils.book_append_sheet(book, guide, "راهنما");
  const out = XLSX.write(book, { bookType: "xlsx", type: "array", cellStyles: true }) as ArrayBuffer;
  return new Blob([out], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

export const sampleCsv = "کد پیگیری,نام و نام خانوادگی,تلفن همراه,نام شرکت,مرحله ارتباط,اولویت,تاریخ اقدام بعدی,نوع شخصیت\n"
  + "001001,نمونه CSV اول,09120000001,شرکت نمونه,تماس اولیه,متوسط,1405/02/15,حقیقی\n"
  + "001002,نمونه CSV دوم,09120000002,شرکت آزمایش,نیازسنجی شده,بالا,1405/03/01,حقوقی\n";
