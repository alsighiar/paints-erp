"use client";

import { useState } from "react";
import { Eye, EyeOff, ShieldAlert, X } from "lucide-react";

type ProtectedDeleteModalProps = {
  open: boolean;
  title: string;
  description?: string;
  confirmLabel?: string;
  loading?: boolean;
  onClose: () => void;
  onConfirm: (payload: { deletePassword: string; reason: string }) => Promise<void> | void;
};

export function ProtectedDeleteModal({
  open,
  title,
  description = "هذا الإجراء محمي ويتطلب إدخال كلمة مرور الحذف العالمية وسبب واضح لتوثيقه في سجل التدقيق.",
  confirmLabel = "تأكيد الحذف / الإلغاء",
  loading = false,
  onClose,
  onConfirm,
}: ProtectedDeleteModalProps) {
  const [deletePassword, setDeletePassword] = useState("");
  const [reason, setReason] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (reason.trim().length < 3) {
      setError("يجب إدخال سبب واضح (3 أحرف على الأقل)");
      return;
    }
    if (!deletePassword) {
      setError("يجب إدخال كلمة مرور الحذف");
      return;
    }
    try {
      await onConfirm({ deletePassword, reason: reason.trim() });
      setDeletePassword("");
      setReason("");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "فشل تنفيذ الإجراء");
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="erp-card w-full max-w-md shadow-xl">
        <div className="flex items-center justify-between border-b px-5 py-4">
          <div className="flex items-center gap-2 text-red-600 dark:text-red-400">
            <ShieldAlert className="h-5 w-5" />
            <h2 className="text-base font-bold">{title}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 hover:bg-[var(--bg-subtle)]"
            aria-label="إغلاق"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <p className="text-sm text-[var(--text-secondary)]">{description}</p>

          {error && (
            <div className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/60 dark:text-red-200">
              {error}
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-sm font-medium">
              سبب الحذف / الإلغاء <span className="text-red-600">*</span>
            </label>
            <textarea
              className="erp-input min-h-[76px]"
              placeholder="مثال: خطأ في الكمية أو تكرار الفاتورة..."
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required
            />
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-medium">
              كلمة مرور الحذف <span className="text-red-600">*</span>
            </label>
            <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                className="erp-input pl-10"
                placeholder="أدخل كلمة مرور الحذف"
                value={deletePassword}
                onChange={(e) => setDeletePassword(e.target.value)}
                autoComplete="off"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                aria-label={showPassword ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="erp-btn-secondary" disabled={loading}>
              إلغاء
            </button>
            <button type="submit" className="erp-btn-danger" disabled={loading}>
              {loading ? "جاري التنفيذ..." : confirmLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
