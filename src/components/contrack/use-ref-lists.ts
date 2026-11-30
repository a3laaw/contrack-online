"use client";

/**
 * خطاف قراءة القوائم المرجعية لتغذية الاقتراحات (البند 1k — docs/ref-suggest-design.md §1.4):
 * فوق GET /api/ref-lists القائم — والمفتاح المشترك ["ref-lists"] يجعل الاقتراحات تتجدد
 * تلقائياً بعد أي تعديل بالمرجعيات أو المناطق أو الهيكل التنظيمي (بلا إبطال يدوي).
 */

import * as React from "react";
import { useQuery } from "@tanstack/react-query";

import { apiGet } from "./api";
import type { RefSuggestItem } from "@/lib/ref-suggest-core";

export interface RefListRow {
  id: number;
  key: string;
  name: string;
  description: string;
  system: boolean;
  active: boolean;
  items: RefSuggestItem[];
}

/** قراءة القوائم المرجعية — المفعّل منها هو الذي يُغذي الاقتراحات (الفلترة بالنواة/المنتقي) */
export function useRefLists(enabled = true) {
  return useQuery({
    queryKey: ["ref-lists"],
    queryFn: () => apiGet<{ lists: RefListRow[] }>("/api/ref-lists"),
    enabled,
  });
}

/** بنود قائمة بمفتاحها — قائمة غائبة أو استعلام بلا بيانات ⇒ [] (الفشل الصامت موثق بالبطاقة) */
export function useRefItemsByKey(lists: RefListRow[] | undefined, key: string): RefSuggestItem[] {
  return React.useMemo(() => lists?.find((l) => l.key === key)?.items ?? [], [lists, key]);
}
