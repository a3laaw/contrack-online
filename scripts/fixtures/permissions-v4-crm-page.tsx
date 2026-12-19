"use client";

import { useState } from "react";
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import { CrmPilotShell } from "@/components/contrack/CrmPilotShell";
import { ApiError, apiGet, apiPost, clearStoredToken } from "@/components/contrack/api";
import type { User } from "@/components/contrack/contrack-types";
import { CRM_PILOT_ROLE } from "@/lib/permissions-v4-pilot-config";

function Fixture() {
  const client = useQueryClient();
  const key = ["fixture", "crm-login"];
  const auth = useQuery({ queryKey: key, queryFn: async () => {
    try { return (await apiGet<{ user: User }>("/api/auth/me")).user; }
    catch (error) {
      if (error instanceof ApiError && error.status === 401) return null;
      throw error;
    }
  } });
  if (auth.data?.role !== CRM_PILOT_ROLE) return <p role="status" data-crm-fixture-signed-out={auth.data === null}>لا توجد جلسة تجريبية.</p>;
  const logout = async () => {
    clearStoredToken();
    await apiPost("/api/auth/logout");
    await client.invalidateQueries({ queryKey: key });
  };
  return <CrmPilotShell user={auth.data} onLogout={logout} onAuthError={() => { void client.invalidateQueries({ queryKey: key }); }} />;
}

export default function CrmPilotBrowserFixture() {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 15_000, refetchOnWindowFocus: false } } }));
  return <QueryClientProvider client={client}><Fixture /></QueryClientProvider>;
}
