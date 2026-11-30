"use client";

/**
 * حقل نص حر باقتراحات من القوائم المرجعية (البند 1k — docs/ref-suggest-design.md §1.2):
 * النص الحر حاكم — الحقل `Input` بنفس السلوك الحرفي، والاقتراحات تحسين لا شرط:
 * غياب البنود أو فشل جلب القوائم ⇒ الحقل يتصرف كـInput العادي تماماً بلا حوار ولا spinner.
 * - الترشيح بنواة ref-suggest-core النقية (تطبيع عربي موثق — توكِنات AND).
 * - لوحة المفاتيح: أسهم للتنقل، Enter لاختيار المُبرَز، Escape للقفل.
 * - onPick تُنادى عند اختيار اقتراح حصراً (لا الكتابة) — للأب الآلي بالمحافظة (1k).
 */

import * as React from "react";
import { Check } from "lucide-react";

import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { filterSuggestions } from "@/lib/ref-suggest-core";

interface RefSuggestInputProps {
  value: string;
  onChange: (value: string) => void;
  /** أسماء الاقتراحات — بنود القائمة المفعّلة بترتيبها (فارغة ⇒ سلوك Input العادي حرفياً) */
  suggestions: string[];
  id?: string;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  /** تُنادى عند اختيار اقتراح من القائمة حصراً — لا عند الكتابة اليدوية */
  onPick?: (name: string) => void;
  /** aria-label للحقل */
  "aria-label"?: string;
}

export function RefSuggestInput({
  value,
  onChange,
  suggestions,
  id,
  placeholder,
  className,
  disabled,
  onPick,
  "aria-label": ariaLabel,
}: RefSuggestInputProps) {
  const [open, setOpen] = React.useState(false);
  const [hi, setHi] = React.useState(0);
  const listId = React.useId();
  const listRef = React.useRef<HTMLUListElement | null>(null);

  const filtered = React.useMemo(() => filterSuggestions(suggestions, value), [suggestions, value]);
  const show = open && !disabled && filtered.length > 0;

  // إبراز القيمة المطابقة إن وُجدت عند الفتح
  React.useEffect(() => {
    if (open) {
      const idx = filtered.findIndex((n) => n === value);
      setHi(idx >= 0 ? idx : 0);
    }
  }, [open, filtered, value]);

  // تمرير المُبرَز داخل اللوحة أثناء التنقل بالأسهم
  React.useEffect(() => {
    if (!show) return;
    const el = listRef.current?.children[hi] as HTMLElement | undefined;
    el?.scrollIntoView({ block: "nearest" });
  }, [hi, show]);

  const pick = (name: string) => {
    onChange(name);
    onPick?.(name);
    setOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (show && e.key === "ArrowDown") {
      e.preventDefault();
      setHi((h) => (filtered.length === 0 ? 0 : (h + 1) % filtered.length));
    } else if (show && e.key === "ArrowUp") {
      e.preventDefault();
      setHi((h) => (filtered.length === 0 ? 0 : (h - 1 + filtered.length) % filtered.length));
    } else if (show && e.key === "Enter" && filtered[hi]) {
      e.preventDefault();
      pick(filtered[hi]);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

  return (
    <div className="relative w-full">
      <Input
        id={id}
        className={className}
        value={value}
        disabled={disabled}
        placeholder={placeholder}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setHi(0);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={handleKeyDown}
        role="combobox"
        aria-expanded={show}
        aria-controls={show ? listId : undefined}
        aria-autocomplete="list"
        aria-label={ariaLabel}
        autoComplete="off"
      />
      {show ? (
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          // منع فقدان التركيز قبل الالتقاط بالفأرة (النقر على الاقتراح لا يُخرجه من الحقل)
          onMouseDown={(e) => e.preventDefault()}
          className="absolute top-full z-50 mt-1 max-h-60 w-full overflow-y-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-md"
        >
          {filtered.map((n, i) => (
            <li
              key={n}
              role="option"
              aria-selected={n === value}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(n)}
              onMouseEnter={() => setHi(i)}
              className={cn(
                "relative flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none",
                i === hi ? "bg-accent text-accent-foreground" : ""
              )}
            >
              <Check className={cn("size-4 shrink-0", n === value ? "opacity-100" : "opacity-0")} />
              <span className="truncate">{n}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
