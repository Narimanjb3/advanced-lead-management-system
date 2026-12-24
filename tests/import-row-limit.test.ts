import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { assertImportRowLimit, countNonEmptyRows, importRowLimitMessage, jsonRowBatches, MAX_IMPORT_BATCH_ROWS, MAX_IMPORT_ROWS } from "../src/lib/import-limits";
import { parseSpreadsheet } from "../src/lib/spreadsheet";

function csvFile(rowCount: number) {
  const lines = ["fullName", ...Array.from({ length: rowCount }, (_, index) => `Lead ${index + 1}`)];
  return new File([lines.join("\n")], "leads.csv", { type: "text/csv" });
}

describe("Excel import row cap and request batching", () => {
  test("counts only non-empty data rows", () => {
    assert.equal(countNonEmptyRows([["a"], ["", "  "], [null, 0], []]), 2);
  });

  test("accepts up to 200,000 rows while keeping each request capped at 2,000", () => {
    assert.equal(MAX_IMPORT_ROWS, 200000);
    assert.equal(MAX_IMPORT_BATCH_ROWS, 2000);
    assert.doesNotThrow(() => assertImportRowLimit(200000));
    assert.throws(() => assertImportRowLimit(200001), /۲۰۰٬۰۰۱.*۲۰۰٬۰۰۰.*هیچ ردیفی ثبت نشد/);
    assert.match(importRowLimitMessage(200001), /خودکار به دسته‌های امن تقسیم می‌کند/);
  });

  test("parses a 200,000-row file and rejects a file above the full-file cap", async () => {
    const atLimit = await parseSpreadsheet(csvFile(200000));
    assert.equal(atLimit.preview.total, 200000);

    const accepted = await parseSpreadsheet(csvFile(2001));
    assert.equal(accepted.preview.total, 2001);

    await assert.rejects(
      parseSpreadsheet(csvFile(200001)),
      (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.equal((error as Error & { status?: number }).status, 413);
        assert.match(error.message, /۲۰۰٬۰۰۱.*۲۰۰٬۰۰۰.*هیچ ردیفی ثبت نشد/);
        return true;
      },
    );
  });

  test("splits 4,501 rows in order and never exceeds the request row limit", () => {
    const rows = Array.from({ length: 4501 }, (_, index) => ({ index, name: `مخاطب ${index}` }));
    const batches = [...jsonRowBatches(rows, chunk => ({ rows: chunk }))];
    assert.deepEqual(batches.map(batch => batch.length), [2000, 2000, 501]);
    assert.deepEqual(batches.flat(), rows);
    for (const batch of batches) assert.ok(batch.length <= MAX_IMPORT_BATCH_ROWS);
  });

  test("splits by UTF-8 payload bytes and rejects a row that cannot fit alone", () => {
    const rows = [{ value: "الف" }, { value: "ب" }, { value: "ج" }];
    const batches = [...jsonRowBatches(rows, chunk => ({ rows: chunk }), 10, 30)];
    assert.ok(batches.length > 1);
    for (const batch of batches) assert.ok(new TextEncoder().encode(JSON.stringify({ rows: batch })).byteLength <= 30);
    assert.throws(() => [...jsonRowBatches([{ value: "طولانی".repeat(20) }], chunk => ({ rows: chunk }), 10, 30)], /به‌تنهایی/);
  });
});
