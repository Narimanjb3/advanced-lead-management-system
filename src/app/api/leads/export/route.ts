import { NextRequest } from "next/server";
import { and, asc, count, gt } from "drizzle-orm";
import * as XLSX from "@e965/xlsx";
import { db } from "@/db";
import { leads } from "@/db/schema";
import { assert, getActor, listWhere, logEvent, rejected, UserError } from "@/lib/server-crm";
import { csvCell, idLabel } from "@/lib/spreadsheet";
import { columns, entityField, entityTypes, exportColumns, fieldLabel, type WorkspaceConfig } from "@/types/crm";

export const runtime = "nodejs";
export const maxDuration = 180;
const attachment = (name: string, type: string) => ({ "Content-Disposition": `attachment; filename="${name}"`, "Content-Type": type, "Cache-Control": "no-store" });
const xlsxMime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

type ExportKey = typeof exportColumns[number][0];
const validExportKeys = new Set<string>(exportColumns.map(([key]) => key));

function orderedKeys(config: WorkspaceConfig): ExportKey[] {
  const hidden = new Set(config.columns.hidden);
  const ordered = config.columns.excelOrder.filter((k): k is ExportKey => validExportKeys.has(k) && !hidden.has(k));
  return ordered.length ? ordered : exportColumns.map(([key]) => key);
}

function workbook(sheet: XLSX.WorkSheet, headerCount: number): ArrayBuffer {
  const book = XLSX.utils.book_new();
  book.Workbook = { Views: [{ RTL: true }] };
  sheet["!cols"] = Array.from({ length: headerCount }, (_, index) => ({
    wch: index === headerCount - 1 ? 40 : [5, 10, 20, 21, 23, 24, 25].includes(index) ? 29 : 20,
  }));
  sheet["!autofilter"] = { ref: sheet["!ref"]! };
  XLSX.utils.book_append_sheet(book, sheet, "پرونده‌ها");
  return XLSX.write(book, { type: "array", bookType: "xlsx", compression: true }) as ArrayBuffer;
}

export async function GET(req: NextRequest) {
  try {
    const actor = await getActor(req);
    const config = actor.settings.config;
    const query = new URLSearchParams(req.nextUrl.searchParams);
    if (query.get("template") === "true") {
      assert(actor.rights.import || actor.rights.sync || actor.rights.export);
      const headings = columns.map(([key]) => fieldLabel(key, config));
      const fullHeadings = [...headings, fieldLabel(entityField[0], config)];
      const sheet = XLSX.utils.aoa_to_sheet([fullHeadings, fullHeadings.map((_, idx) => idx === fullHeadings.length - 1 ? entityTypes[0] : "")], { dense: true });
      return new Response(workbook(sheet, fullHeadings.length), { headers: attachment("dot-crm-template.xlsx", xlsxMime) });
    }
    assert(actor.rights.export);
    const format = query.get("format") === "csv" ? "csv" : "xlsx";
    const where = listWhere(query, actor);
    if (query.get("preview") === "true") {
      const [{ total }] = await db.select({ total: count() }).from(leads).where(where);
      return Response.json({ total });
    }
    const keys = orderedKeys(config);
    const exportHeadings = [...keys.map((key) => fieldLabel(key, config)), idLabel];
    const rowValues = (item: typeof leads.$inferSelect) => [...keys.map((key) => item[key] ?? ""), item.id];

    const file = `dot-crm-${new Date().toISOString().slice(0, 10)}`;
    const filter = query.get("scope") || query.get("queue") || "all";
    async function* pages() {
      let cursor: string | undefined;
      for (;;) {
        const batch: (typeof leads.$inferSelect)[] = await db.select().from(leads).where(and(where, cursor ? gt(leads.id, cursor) : undefined)).orderBy(asc(leads.id)).limit(1800);
        if (!batch.length) break;
        yield batch;
        cursor = batch.at(-1)?.id;
        if (batch.length < 1800) break;
      }
    }
    const note = (total: number) => logEvent(db, actor, "excel.export", "خروجی پرونده‌ها تهیه شد", { detail: `${file}.${format}`, meta: { total, format, filter, state: "done" } });
    if (format === "csv") {
      const encoder = new TextEncoder();
      const iterator = pages();
      let total = 0;
      const stream = new ReadableStream<Uint8Array>({
        start(controller) { controller.enqueue(encoder.encode("\ufeff" + exportHeadings.map(csvCell).join(",") + "\r\n")); },
        async pull(controller) {
          try {
            const data = await iterator.next();
            if (data.done) { await note(total); controller.close(); return; }
            total += data.value.length;
            controller.enqueue(encoder.encode(data.value.map((item) => rowValues(item).map(csvCell).join(",")).join("\r\n") + "\r\n"));
          } catch (err) { controller.error(err); }
        },
        async cancel() { await iterator.return(undefined); },
      });
      return new Response(stream, { headers: attachment(`${file}.csv`, "text/csv; charset=utf-8") });
    }
    const [{ total: estimate }] = await db.select({ total: count() }).from(leads).where(where);
    if (estimate > 120_000) throw new UserError("برای خروجی بیش از ۱۲۰٬۰۰۰ پرونده، CSV یا بازهٔ کوچک‌تر انتخاب کنید.", 413);
    let total = 0;
    const sheet = XLSX.utils.aoa_to_sheet([exportHeadings], { dense: true });
    for await (const batch of pages()) {
      total += batch.length;
      if (total > 120_000) throw new UserError("حجم خروجی از سقف فایل اکسل عبور کرد؛ CSV انتخاب کنید.", 413);
      XLSX.utils.sheet_add_aoa(sheet, batch.map(rowValues), { origin: -1 });
    }
    const content = workbook(sheet, exportHeadings.length);
    await note(total);
    return new Response(content, { headers: attachment(`${file}.xlsx`, xlsxMime) });
  } catch (err) { return rejected(err); }
}
