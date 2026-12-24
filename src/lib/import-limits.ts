export const MAX_IMPORT_ROWS = 200_000;
export const MAX_IMPORT_BATCH_ROWS = 2_000;
export const MAX_IMPORT_BATCH_BYTES = 7 * 1024 * 1024;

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
  return `این فایل ${count} ردیف داده دارد و از سقف ${limit} ردیف برای یک فایل بیشتر است. هیچ ردیفی ثبت نشد؛ فایل را کوچک‌تر کنید. تا سقف مجاز، سامانه آن را خودکار به دسته‌های امن تقسیم می‌کند.`;
}

export function assertImportRowLimit(total: number) {
  if (total > MAX_IMPORT_ROWS) throw new Error(importRowLimitMessage(total));
}

/** Split rows into bounded JSON requests without changing their order. */
export function* jsonRowBatches<T>(
  rows: Iterable<T>,
  payloadFor: (rows: T[]) => unknown,
  maxRows = MAX_IMPORT_BATCH_ROWS,
  maxBytes = MAX_IMPORT_BATCH_BYTES,
): Generator<T[]> {
  const encoder = new TextEncoder();
  const emptyPayload = JSON.stringify(payloadFor([]));
  if (emptyPayload === undefined) throw new Error("ساختار درخواست اکسل قابل آماده‌سازی نیست.");
  const baseBytes = encoder.encode(emptyPayload).byteLength;
  let batch: T[] = [];
  let bytes = baseBytes;

  for (const row of rows) {
    const serialized = JSON.stringify(row);
    if (serialized === undefined) throw new Error("یک ردیف فایل قابل تبدیل به درخواست امن نیست.");
    const rowBytes = encoder.encode(serialized).byteLength;
    const projected = bytes + rowBytes + (batch.length ? 1 : 0);
    if (baseBytes + rowBytes > maxBytes) throw new Error("یک ردیف فایل به‌تنهایی از سقف امن درخواست اکسل بزرگ‌تر است؛ مقدارهای آن را کوتاه کنید.");
    if (batch.length && (batch.length >= maxRows || projected > maxBytes)) {
      yield batch;
      batch = [];
      bytes = baseBytes;
    }
    batch.push(row);
    bytes += rowBytes + (batch.length > 1 ? 1 : 0);
  }
  if (batch.length) yield batch;
}
