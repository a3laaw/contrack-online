"use client"

import * as React from "react"
import * as SelectPrimitive from "@radix-ui/react-select"
import { CheckIcon, ChevronDownIcon, ChevronUpIcon, SearchIcon } from "lucide-react"

import { normalizeArabic } from "@/lib/arabic"
import { cn } from "@/lib/utils"

function Select({
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Root>) {
  return <SelectPrimitive.Root data-slot="select" dir="rtl" {...props} />
}

function SelectGroup({
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Group>) {
  return <SelectPrimitive.Group data-slot="select-group" {...props} />
}

function SelectValue({
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Value>) {
  return <SelectPrimitive.Value data-slot="select-value" {...props} />
}

function SelectTrigger({
  className,
  size = "default",
  children,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Trigger> & {
  size?: "sm" | "default"
}) {
  return (
    <SelectPrimitive.Trigger
      data-slot="select-trigger"
      data-size={size}
      className={cn(
        "border-input data-[placeholder]:text-muted-foreground [&_svg:not([class*='text-'])]:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:ring-destructive/20 aria-invalid:border-destructive flex w-fit items-center justify-between gap-2 rounded-md border bg-transparent px-3 py-2 text-sm whitespace-nowrap shadow-xs transition-[color,box-shadow] outline-none focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50 data-[size=default]:h-9 data-[size=sm]:h-8 *:data-[slot=select-value]:line-clamp-1 *:data-[slot=select-value]:flex *:data-[slot=select-value]:items-center *:data-[slot=select-value]:gap-2 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className
      )}
      {...props}
    >
      {children}
      <SelectPrimitive.Icon asChild>
        <ChevronDownIcon className="size-4 opacity-50" />
      </SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
  )
}

function SelectContent({
  className,
  children,
  position = "popper",
  searchable = true,
  searchPlaceholder = "بحث…",
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Content> & {
  /** إظهار/إخفاء صندوق البحث — الافتراضي: البحث في كل قوائم الاختيار (القصيرة والطويلة) */
  searchable?: boolean
  searchPlaceholder?: string
}) {
  const viewportRef = React.useRef<HTMLDivElement>(null)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const searchGuardRef = React.useRef(false)
  const [query, setQuery] = React.useState("")
  const [visibleCount, setVisibleCount] = React.useState<number | null>(null)

  // كل فتح: تسليح الحارس وإعادة محاولة التركيز للإدخال حتى ينجح فعلًا (قبل التموضع قد
  // يفشل focus صامتًا). onOpen يُستدعى من ref callback للإدخال لحظة إلحاق عقدته في كل
  // فتح — بورتال Radix يركّب المحتوى في تمريرة لاحقة وقد يُبقي المكوّن حيًّا عبر الإغلاق،
  // فلا يُعتمد على إعادة التركيب ولا على مراجع التركيب الأول. وعند تموضع القائمة يعيد
  // Radix التركيز للبند المحدد (focusSelectedItem بعد isPositioned) — حارس لقطة واحدة
  // يصد هذا الانتقال الأول ولا يزول سلاحه إلا عند نجاح التركيز الفعلي، ويُسلَّم عند نيّة
  // المستخدم (أسهم/Enter من صندوق البحث أو نقرة على بند) فيبقى التنقل الطبيعي كما هو
  const onOpenRef = React.useRef<() => void>(() => {})
  // مرجع مستقر الهوية: يُستدعى عند إلحاق/فك إلحاق عقدة الإدخال فقط — دالة inline جديدة
  // في كل عرض تعيد الإلحاق في كل تصفير بحث فتمحو ما كتبه المستخدم
  const handleInputRef = React.useCallback((node: HTMLInputElement | null) => {
    inputRef.current = node
    if (node) onOpenRef.current()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  React.useEffect(() => {
    let tries = 0
    const focusInput = () => {
      const el = inputRef.current
      if (!el) return
      el.focus()
      if (document.activeElement === el) return
      if (tries++ < 12) setTimeout(focusInput, 50)
    }
    const onDocFocusIn = (e: FocusEvent) => {
      const target = e.target as HTMLElement | null
      if (!target || !searchGuardRef.current) return
      if (target === inputRef.current || target.closest?.('[data-slot="select-search"]')) return
      if (target.matches?.('[data-slot="select-item"]') || target.closest?.('[data-slot="select-content"]')) {
        inputRef.current?.focus()
        // يزول سلاح الحارس فقط عند نجاح التركيز الفعلي
        if (document.activeElement === inputRef.current) searchGuardRef.current = false
      }
    }
    const onDocPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null
      if (target?.closest?.('[data-slot="select-item"]')) searchGuardRef.current = false
    }
    onOpenRef.current = () => {
      searchGuardRef.current = searchable
      tries = 0
      setQuery("") // كل فتح يبدأ بحثًا جديدًا — حالة SelectContent تنجو من إغلاق القائمة
      focusInput()
    }
    document.addEventListener("focusin", onDocFocusIn, true)
    document.addEventListener("pointerdown", onDocPointerDown, true)
    return () => {
      searchGuardRef.current = false
      document.removeEventListener("focusin", onDocFocusIn, true)
      document.removeEventListener("pointerdown", onDocPointerDown, true)
    }
  }, [searchable])

  // التصفية الفورية: العناصر غير المطابقة تُخفى فقط (تبقى محمّلة) فلا تتأثر تسمية الزناد ولا القيم
  React.useEffect(() => {
    const root = viewportRef.current
    if (!root) return
    const q = normalizeArabic(query)
    const tokens = q.split(" ").filter(Boolean)
    let visible = 0
    const items = Array.from(root.querySelectorAll<HTMLElement>('[data-slot="select-item"]'))
    for (const el of items) {
      const hay = normalizeArabic(el.textContent || "")
      const hit = !q || tokens.every((t) => hay.includes(t))
      el.style.display = hit ? "" : "none"
      if (hit) visible++
    }
    // عناوين المجموعات تُخفى إذا اختفت كل بنودها
    for (const label of Array.from(root.querySelectorAll<HTMLElement>('[data-slot="select-label"]'))) {
      let any = false
      let node = label.nextElementSibling as HTMLElement | null
      while (node) {
        if (node.matches('[data-slot="select-label"]')) break
        if (node.matches('[data-slot="select-item"]') && node.style.display !== "none") { any = true; break }
        node = node.nextElementSibling as HTMLElement | null
      }
      label.style.display = any ? "" : "none"
    }
    setVisibleCount(searchable ? visible : null)
  }, [query, searchable, children])

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    // مفاتيح الكتابة والتحرير تتوقف عند الإدخال ولا تصل لمعالج Radix على القائمة:
    // typeahead في Radix (أي مفتاح بطول حرف) يركز بندًا مطابقًا فيسرق التركيز ويمنع
    // الكتابة العربية، وHome/End/PageUp/PageDown تقفز للبنود بدل تحريك مؤشر النص
    const isTextKey = e.key.length === 1 && !e.ctrlKey && !e.metaKey
    const isEditNavKey = e.key === "Home" || e.key === "End" || e.key === "PageUp" || e.key === "PageDown"
    if (isTextKey || isEditNavKey || e.nativeEvent.isComposing) {
      e.stopPropagation()
      return // سلوك الإدخال الطبيعي: الحرف يُكتب والتصفية عبر onChange والمؤشر يتحرك
    }
    const root = viewportRef.current
    if (!root) return
    const items = Array.from(root.querySelectorAll<HTMLElement>('[data-slot="select-item"]')).filter(
      (el) => el.style.display !== "none"
    )
    const active = root.ownerDocument.activeElement as HTMLElement | null
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      // تنقل بين الظاهر حصرًا (سلوك Radix الافتراضي يمرّ بالبنود المخفية)
      e.preventDefault()
      e.stopPropagation()
      searchGuardRef.current = false // نيّة المستخدم التنقل — يُسلَّم الحارس
      const idx = items.findIndex((el) => el === active)
      const next = e.key === "ArrowDown" ? Math.min(idx + 1, items.length - 1) : Math.max(idx - 1, 0)
      items[next]?.focus()
    } else if (e.key === "Enter") {
      if (active?.matches('[data-slot="select-item"]')) {
        // التركيز على بند: نترك Enter يصل لمعالج Radix على البند فيختار عبر المسار الأصلي
        // (click() هنا لا يختار: معالج النقر في Radix يتجاهل الفأرة بعد pointerType="mouse")
        return
      }
      e.preventDefault()
      e.stopPropagation()
      // Enter من صندوق البحث مباشرة: نمرر Enter للبند الظاهر الأول ليُختار عبر مسار Radix
      const target = items[0]
      target?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }))
    }
  }

  return (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Content
        data-slot="select-content"
        className={cn(
          "bg-popover text-popover-foreground data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 relative z-50 max-h-(--radix-select-content-available-height) min-w-[8rem] origin-(--radix-select-content-transform-origin) overflow-x-hidden overflow-y-auto rounded-md border shadow-md",
          position === "popper" &&
            "data-[side=bottom]:translate-y-1 data-[side=left]:-translate-x-1 data-[side=right]:translate-x-1 data-[side=top]:-translate-y-1",
          className
        )}
        position={position}
        {...props}
      >
        {searchable && (
          // النقر أو مجرد وصول المؤشر لصندوق البحث يعيد التركيز للإدخال: Radix يركز البند
          // الأخير عند مرور المؤشر فوقه (onPointerMove)، فبدون هذا يبقى التركيز على البند
          // ولا تدخل الأحرف في صندوق البحث. preventDefault يمنع تركيز أسلاف القائمة
          <div
            data-slot="select-search"
            className="sticky top-0 z-10 border-b bg-popover px-2 py-1.5"
            onPointerEnter={() => inputRef.current?.focus()}
            onPointerDown={(e) => {
              e.preventDefault()
              inputRef.current?.focus()
            }}
          >
            <div className="relative">
              <SearchIcon className="pointer-events-none absolute right-2 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <input
                ref={handleInputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                placeholder={searchPlaceholder}
                className="h-7 w-full rounded-sm bg-transparent pr-8 text-sm outline-none placeholder:text-muted-foreground"
              />
            </div>
          </div>
        )}
        <SelectScrollUpButton />
        <SelectPrimitive.Viewport
          ref={viewportRef}
          className={cn(
            "p-1",
            position === "popper" &&
              "h-[var(--radix-select-trigger-height)] w-full min-w-[var(--radix-select-trigger-width)] scroll-my-1"
          )}
        >
          {children}
          {searchable && visibleCount === 0 && (
            <div className="py-4 text-center text-sm text-muted-foreground">لا نتائج مطابقة</div>
          )}
        </SelectPrimitive.Viewport>
        <SelectScrollDownButton />
      </SelectPrimitive.Content>
    </SelectPrimitive.Portal>
  )
}

function SelectLabel({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Label>) {
  return (
    <SelectPrimitive.Label
      data-slot="select-label"
      className={cn("text-muted-foreground px-2 py-1.5 text-xs", className)}
      {...props}
    />
  )
}

function SelectItem({
  className,
  children,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Item>) {
  return (
    <SelectPrimitive.Item
      data-slot="select-item"
      className={cn(
        "focus:bg-accent focus:text-accent-foreground [&_svg:not([class*='text-'])]:text-muted-foreground relative flex w-full cursor-default items-center gap-2 rounded-sm py-1.5 pr-8 pl-2 text-sm outline-hidden select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 *:[span]:last:flex *:[span]:last:items-center *:[span]:last:gap-2",
        className
      )}
      {...props}
    >
      <span className="absolute right-2 flex size-3.5 items-center justify-center">
        <SelectPrimitive.ItemIndicator>
          <CheckIcon className="size-4" />
        </SelectPrimitive.ItemIndicator>
      </span>
      <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
    </SelectPrimitive.Item>
  )
}

function SelectSeparator({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Separator>) {
  return (
    <SelectPrimitive.Separator
      data-slot="select-separator"
      className={cn("bg-border pointer-events-none -mx-1 my-1 h-px", className)}
      {...props}
    />
  )
}

function SelectScrollUpButton({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.ScrollUpButton>) {
  return (
    <SelectPrimitive.ScrollUpButton
      data-slot="select-scroll-up-button"
      className={cn(
        "flex cursor-default items-center justify-center py-1",
        className
      )}
      {...props}
    >
      <ChevronUpIcon className="size-4" />
    </SelectPrimitive.ScrollUpButton>
  )
}

function SelectScrollDownButton({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.ScrollDownButton>) {
  return (
    <SelectPrimitive.ScrollDownButton
      data-slot="select-scroll-down-button"
      className={cn(
        "flex cursor-default items-center justify-center py-1",
        className
      )}
      {...props}
    >
      <ChevronDownIcon className="size-4" />
    </SelectPrimitive.ScrollDownButton>
  )
}

export {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectScrollDownButton,
  SelectScrollUpButton,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
}
