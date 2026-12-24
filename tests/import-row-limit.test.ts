import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { assertImportRowLimit, countNonEmptyRows, importRowLimitMessage, MAX_IMPORT_ROWS } from "../src/lib/import-limits";
import { parseSpreadsheet } from "../src/lib/spreadsheet";

function csvFile(rowCount: number) {
  const lines = ["fullName", ...Array.from({ length: rowCount }, (_, index) => `Lead ${index + 1}`)];
  return new File([lines.join("\n")], "leads.csv", { type: "text/csv" });
}

describe("Excel import row cap", () => {
  test("counts only non-empty data rows", () => {
    assert.equal(countNonEmptyRows([["a"], ["", "  "], [null, 0], []]), 2);
  });

  test("permits exactly 2,000 rows and rejects 2,001 with a clear count", () => {
    assert.equal(MAX_IMPORT_ROWS, 2000);
    assert.doesNotThrow(() => assertImportRowLimit(2000));
    assert.throws(() => assertImportRowLimit(2001), /۲٬۰۰۱.*۲٬۰۰۰.*هیچ ردیفی ثبت نشد/);
    assert.match(importRowLimitMessage(2001), /تقسیم کنید/);
  });

  test("parses a 2,000-row CSV and rejects a 2,001-row CSV before returning rows", async () => {
    const accepted = await parseSpreadsheet(csvFile(2000));
    assert.equal(accepted.preview.total, 2000);

    await assert.rejects(
      parseSpreadsheet(csvFile(2001)),
      (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.equal((error as Error & { status?: number }).status, 413);
        assert.match(error.message, /۲٬۰۰۱.*۲٬۰۰۰.*هیچ ردیفی ثبت نشد/);
        return true;
      },
    );
  });
});
