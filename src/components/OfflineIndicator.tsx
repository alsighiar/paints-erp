"use client";

import { useEffect, useState } from "react";
import { Wifi, WifiOff, Clock } from "lucide-react";
import { listOfflineDrafts } from "@/src/lib/offline-store";

export function OfflineIndicator() {
  const [online, setOnline] = useState(true);
  const [draftCount, setDraftCount] = useState(0);

  useEffect(() => {
    setOnline(navigator.onLine);
    const updateStatus = () => setOnline(navigator.onLine);
    const refreshDrafts = () => {
      listOfflineDrafts()
        .then((d) => setDraftCount(d.length))
        .catch(() => setDraftCount(0));
    };
    refreshDrafts();

    window.addEventListener("online", updateStatus);
    window.addEventListener("offline", updateStatus);
    window.addEventListener("erp-offline-drafts-changed", refreshDrafts);
    return () => {
      window.removeEventListener("online", updateStatus);
      window.removeEventListener("offline", updateStatus);
      window.removeEventListener("erp-offline-drafts-changed", refreshDrafts);
    };
  }, []);

  return (
    <div className="flex items-center gap-2 text-xs">
      {draftCount > 0 && (
        <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
          <Clock className="h-3.5 w-3.5" />
          <span className="num">{draftCount}</span>
          <span>مسودة محلية</span>
        </span>
      )}
      <span
        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-medium ${
          online
            ? "border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
            : "border-red-300 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/60 dark:text-red-300"
        }`}
      >
        {online ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
        <span>{online ? "متصل" : "غير متصل (وضع المسودة)"}</span>
      </span>
    </div>
  );
}
