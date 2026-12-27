"use client";

import { useState } from "react";
import { FileSpreadsheet, Printer } from "lucide-react";
import { exportToExcel, printArabicDocument, type ExportColumn } from "@/src/lib/export";
import { useToast } from "./Toast";

type ExportButtonsProps<Row extends object> = {
  title: string;
  subtitle?: string;
  fileName: string;
  columns: ExportColumn<Row>[];
  rows: Row[];
  disabled?: boolean;
};

export function ExportButtons<Row extends object>({
  title,
  subtitle,
  fileName,
  columns,
  rows,
  disabled = false,
}: ExportButtonsProps<Row>) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);

  function handleExcel() {
    try {
      setBusy(true);
      exportToExcel({ title, subtitle, columns, rows }, fileName);
      toast("تم تصدير ملف Excel بنجاح");
    } catch (err) {
      toast(err instanceof Error ? err.message : "فشل تصدير Excel", "error");
    } finally {
      setBusy(false);
    }
  }

  function handlePdf() {
    try {
      setBusy(true);
      printArabicDocument({ title, subtitle, columns, rows });
    } catch (err) {
      toast(err instanceof Error ? err.message : "فشل فتح نافذة الطباعة/PDF", "error");
    } finally {
      setBusy(false);
    }
  }

  const isDisabled = disabled || busy || rows.length === 0;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" onClick={handleExcel} disabled={isDisabled} className="erp-btn-secondary">
        <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
        <span>تصدير Excel</span>
      </button>
      <button type="button" onClick={handlePdf} disabled={isDisabled} className="erp-btn-secondary">
        <Printer className="h-4 w-4 text-blue-600" />
        <span>طباعة / PDF</span>
      </button>
    </div>
  );
}
