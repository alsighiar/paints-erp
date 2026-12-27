import Decimal from "decimal.js";
import * as XLSX from "xlsx";

export type ExportValue = string | number | boolean | Date | Decimal | null;

export type ExportColumn<Row> = {
  key: keyof Row;
  label: string;
  align?: "left" | "center" | "right";
  numeric?: boolean;
};

export type ExportDocument<Row extends object> = {
  title: string;
  subtitle?: string;
  columns: ExportColumn<Row>[];
  rows: Row[];
};

function displayValue(value: unknown): string {
  if (value === null || value === undefined) {
    return "";
  }
  if (value instanceof Decimal) {
    return value.toFixed();
  }
  if (value instanceof Date) {
    return value.toLocaleDateString("ar-EG");
  }
  return String(value);
}

function safeFileName(fileName: string, extension: string): string {
  const normalized = fileName
    .trim()
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-")
    .replace(/\.+$/g, "");
  if (!normalized) {
    throw new TypeError("A valid file name is required");
  }
  return `${normalized.replace(/\.xlsx$/i, "")}.${extension}`;
}

function tryParseNumeric(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (value instanceof Decimal) return value.toNumber();
  if (typeof value === "string") {
    const cleaned = value.replace(/,/g, "").trim();
    if (/^-?\d+(\.\d+)?$/.test(cleaned)) {
      const num = Number(cleaned);
      if (Number.isFinite(num)) return num;
    }
  }
  return null;
}

export function buildExcelWorkbook<Row extends object>(
  document: ExportDocument<Row>,
): XLSX.WorkBook {
  const headerRows: (string | number)[][] = [[document.title]];
  if (document.subtitle) {
    headerRows.push([document.subtitle]);
  }
  headerRows.push([]);
  headerRows.push(document.columns.map((column) => column.label));

  const bodyRows = document.rows.map((row) =>
    document.columns.map((column) => {
      const value: unknown = row[column.key];
      if (column.numeric) {
        const parsed = tryParseNumeric(value);
        if (parsed !== null) return parsed;
      }
      if (value instanceof Decimal) return value.toNumber();
      if (value instanceof Date) return value.toISOString().slice(0, 10);
      if (
        value === null ||
        typeof value === "string" ||
        typeof value === "number" ||
        typeof value === "boolean"
      ) {
        return value;
      }
      return value === undefined ? null : String(value);
    }),
  );

  const data = [...headerRows, ...bodyRows];
  const worksheet = XLSX.utils.aoa_to_sheet(data);
  worksheet["!views"] = [{ rightToLeft: true }];
  worksheet["!cols"] = document.columns.map((col, idx) => {
    const maxLen = Math.max(
      col.label.length,
      ...bodyRows.map((r) => String(r[idx] ?? "").length),
      10,
    );
    return { wch: Math.min(maxLen + 4, 42) };
  });

  if (document.columns.length > 1) {
    worksheet["!merges"] = [
      { s: { r: 0, c: 0 }, e: { r: 0, c: document.columns.length - 1 } },
      ...(document.subtitle
        ? [{ s: { r: 1, c: 0 }, e: { r: 1, c: document.columns.length - 1 } }]
        : []),
    ];
  }

  const workbook = XLSX.utils.book_new();
  const sheetName =
    document.title.replace(/[:\\/?*\[\]]/g, "").slice(0, 31) || "تقرير";
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);
  return workbook;
}

export function exportToExcel<Row extends object>(
  document: ExportDocument<Row>,
  fileName: string,
): void {
  if (typeof window === "undefined") {
    throw new Error("Excel export is only available in a browser");
  }
  const workbook = buildExcelWorkbook(document);
  XLSX.writeFile(workbook, safeFileName(fileName, "xlsx"));
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function renderPrintableDocument<Row extends object>(
  document: ExportDocument<Row>,
): string {
  const headers = document.columns
    .map(
      (column) =>
        `<th style="text-align:${column.align ?? "right"}">${escapeHtml(column.label)}</th>`,
    )
    .join("");
  const rows = document.rows
    .map(
      (row) =>
        `<tr>${document.columns
          .map(
            (column) =>
              `<td class="${column.numeric ? "num" : ""}" style="text-align:${column.align ?? "right"}">${escapeHtml(
                displayValue(row[column.key]),
              )}</td>`,
          )
          .join("")}</tr>`,
    )
    .join("");
  const subtitle = document.subtitle
    ? `<p class="subtitle">${escapeHtml(document.subtitle)}</p>`
    : "";
  const printedAt = new Date().toLocaleString("ar-EG", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(document.title)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700&family=JetBrains+Mono:wght@400;600&display=swap" rel="stylesheet">
  <style>
    @page { size: auto; margin: 12mm; }
    :root { color-scheme: light; }
    * { box-sizing: border-box; }
    body { color: #0f172a; font-family: "Cairo", "Noto Sans Arabic", Tahoma, Arial, sans-serif; margin: 20px; direction: rtl; font-size: 12px; }
    .doc-header { border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 16px; display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; }
    h1 { font-size: 20px; margin: 0 0 6px; font-weight: 700; color: #0f172a; }
    .subtitle { color: #475569; margin: 0; font-size: 12px; }
    .meta { color: #64748b; font-size: 11px; white-space: nowrap; }
    table { border-collapse: collapse; direction: rtl; width: 100%; table-layout: auto; }
    th, td { border: 1px solid #cbd5e1; padding: 7px 9px; vertical-align: middle; word-break: break-word; }
    th { background: #f1f5f9; font-weight: 700; color: #0f172a; font-size: 11.5px; }
    tbody tr:nth-child(even) { background: #f8fafc; }
    tr { break-inside: avoid; page-break-inside: avoid; }
    .num { font-family: "JetBrains Mono", ui-monospace, monospace; font-variant-numeric: tabular-nums; }
    .doc-footer { margin-top: 24px; padding-top: 10px; border-top: 1px solid #e2e8f0; display: flex; justify-content: space-between; font-size: 11px; color: #64748b; }
    @media print {
      body { margin: 0; }
      th { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      tbody tr:nth-child(even) { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    }
  </style>
</head>
<body>
  <div class="doc-header">
    <div>
      <h1>${escapeHtml(document.title)}</h1>
      ${subtitle}
    </div>
    <div class="meta">تاريخ الطباعة: ${escapeHtml(printedAt)}</div>
  </div>
  <table><thead><tr>${headers}</tr></thead><tbody>${rows}</tbody></table>
  <div class="doc-footer">
    <span>إجمالي السجلات: ${document.rows.length}</span>
    <span>نظام إدارة الدهانات ومواد البناء</span>
  </div>
</body>
</html>`;
}

export function printArabicDocument<Row extends object>(
  document: ExportDocument<Row>,
): void {
  if (typeof window === "undefined") {
    throw new Error("Print export is only available in a browser");
  }

  const printWindow = window.open("", "_blank");
  if (!printWindow) {
    throw new Error("The print window was blocked by the browser");
  }

  printWindow.opener = null;
  printWindow.document.open();
  printWindow.document.write(renderPrintableDocument(document));
  printWindow.document.close();

  const triggerPrint = () => {
    printWindow.focus();
    printWindow.print();
  };

  if ("fonts" in printWindow.document && printWindow.document.fonts?.ready) {
    printWindow.document.fonts.ready.then(() => {
      setTimeout(triggerPrint, 120);
    });
  } else {
    setTimeout(triggerPrint, 300);
  }
}

export function printInvoice<Row extends object>(
  document: ExportDocument<Row>,
): void {
  printArabicDocument(document);
}

export function printReport<Row extends object>(
  document: ExportDocument<Row>,
): void {
  printArabicDocument(document);
}
