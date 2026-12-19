"use client";

import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MODULE_LABELS, type BundleModule } from "@/lib/permissions-v4-bundles";

/** Entry point only: permissions state and review stay in the central screen. */
export function ModulePermissionsShortcut({ code, onOpen }: { code: BundleModule; onOpen: (code: BundleModule) => void }) {
  return <div className="flex justify-end">
    <Button id="module-permissions-shortcut" type="button" variant="outline" size="sm" className="h-auto min-h-9 whitespace-normal text-start" onClick={() => onOpen(code)}>
      <ShieldCheck className="size-4" aria-hidden /> صلاحيات {MODULE_LABELS[code]}
    </Button>
  </div>;
}
