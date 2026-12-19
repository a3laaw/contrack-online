"use client";

import { Button } from "@/components/ui/button";
import { OpportunitiesView } from "./OpportunitiesView";
import type { User } from "./contrack-types";

export function CrmPilotShell({ user, onLogout, onAuthError }: { user: User; onLogout: () => void; onAuthError: () => void }) {
  return <main dir="rtl" className="min-h-screen" aria-label="مساحة تجربة فرص البيع">
    <header className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 border-b p-4">
      <span className="text-sm font-medium">{user.companyName || "الشركة التجريبية"}</span>
      <Button size="sm" variant="outline" type="button" onClick={onLogout}>تسجيل الخروج</Button>
    </header>
    <OpportunitiesView key={`${user.companyId}:${user.id}`} user={user} onAuthError={onAuthError} onIssueQuote={() => undefined} />
  </main>;
}
