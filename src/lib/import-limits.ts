export const MAX_IMPORT_ROWS = 2000;

export function countNonEmptyRows(rows: readonly (readonly unknown[])[]) {
  let total = 0;
  for (const row of rows) {
    if (row?.some((cell) => String(cell ?? "").trim() !== "")) total++;
  }
  return total;
}

export function importRowLimitMessage(total: number) {
  const count = new Intl.NumberFormat("fa-IR").format(total);
  const limit = new Intl.NumberFormat("fa-IR").format(MAX_IMPORT_ROWS);
  return `این فایل ${count} ردیف داده دارد و سقف هر نوبت ورود ${limit} ردیف است. هیچ ردیفی ثبت نشد؛ فایل را به بخش‌های حداکثر ${limit} ردیفی تقسیم کنید.`;
}

export function assertImportRowLimit(total: number) {
  if (total > MAX_IMPORT_ROWS) throw new Error(importRowLimitMessage(total));
}
