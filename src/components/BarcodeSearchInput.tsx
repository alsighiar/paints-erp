"use client";

import { useEffect, useRef, useState } from "react";
import { Barcode, Search } from "lucide-react";

export type SearchableItem = {
  id: string;
  code: string;
  barcode?: string | null;
  name: string;
  baseUnit: { id: string; name: string; symbol: string };
  itemUnits?: Array<{
    unitId: string;
    barcode?: string | null;
    conversionFactor: string;
    unit: { id: string; name: string; symbol: string };
  }>;
  prices?: Array<{
    unitPrice: string;
    priceList: { tier: string };
  }>;
};

type BarcodeSearchInputProps = {
  items: SearchableItem[];
  onSelect: (item: SearchableItem, matchedUnitId?: string) => void;
  placeholder?: string;
  className?: string;
  autoFocus?: boolean;
};

export function BarcodeSearchInput({
  items,
  onSelect,
  placeholder = "ابحث بالاسم أو الكود أو امسح الباركود...",
  className = "",
  autoFocus = false,
}: BarcodeSearchInputProps) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const q = query.trim().toLowerCase();
  const filtered = q
    ? items
        .filter((it) => {
          if (it.code.toLowerCase().includes(q)) return true;
          if (it.name.toLowerCase().includes(q)) return true;
          if (it.barcode && it.barcode.toLowerCase().includes(q)) return true;
          if (it.itemUnits?.some((u) => u.barcode && u.barcode.toLowerCase().includes(q))) return true;
          return false;
        })
        .slice(0, 10)
    : items.slice(0, 8);

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" && q) {
      e.preventDefault();
      // Exact barcode or code match first (barcode scanner behavior)
      for (const it of items) {
        if (it.barcode && it.barcode.toLowerCase() === q) {
          onSelect(it, it.baseUnit.id);
          setQuery("");
          setOpen(false);
          return;
        }
        const matchedUnit = it.itemUnits?.find((u) => u.barcode && u.barcode.toLowerCase() === q);
        if (matchedUnit) {
          onSelect(it, matchedUnit.unitId);
          setQuery("");
          setOpen(false);
          return;
        }
        if (it.code.toLowerCase() === q) {
          onSelect(it, it.baseUnit.id);
          setQuery("");
          setOpen(false);
          return;
        }
      }
      if (filtered.length === 1) {
        onSelect(filtered[0], filtered[0].baseUnit.id);
        setQuery("");
        setOpen(false);
      }
    }
  }

  return (
    <div ref={wrapRef} className={`relative ${className}`}>
      <div className="relative">
        <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
        <input
          type="text"
          value={query}
          autoFocus={autoFocus}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className="erp-input pr-9 pl-9"
        />
        <Barcode className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
      </div>

      {open && filtered.length > 0 && (
        <div className="absolute z-40 mt-1 max-h-72 w-full overflow-auto rounded-lg border bg-[var(--bg-surface)] shadow-lg">
          {filtered.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelect(item, item.baseUnit.id);
                setQuery("");
                setOpen(false);
              }}
              className="flex w-full items-center justify-between gap-3 border-b px-3 py-2 text-right text-sm last:border-b-0 hover:bg-[var(--bg-subtle)]"
            >
              <div className="min-w-0">
                <div className="truncate font-medium">{item.name}</div>
                <div className="num flex items-center gap-2 text-xs text-[var(--text-muted)]">
                  <span>{item.code}</span>
                  {item.barcode && <span>| باركود: {item.barcode}</span>}
                </div>
              </div>
              <span className="shrink-0 rounded bg-[var(--bg-subtle)] px-2 py-0.5 text-xs">
                {item.baseUnit.symbol}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
