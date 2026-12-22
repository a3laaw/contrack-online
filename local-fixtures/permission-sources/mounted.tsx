"use client";
import * as React from "react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { UsersView } from "@/components/contrack/UsersView";
import type { User } from "@/components/contrack/contrack-types";
import { apiGet } from "@/components/contrack/api";

function View() {
  const { data } = useQuery({ queryKey: ["fixture-session"], queryFn: () => apiGet<{ user: User }>("/api/auth/me") });
  const onAuthError = React.useCallback(() => { throw new Error("fixture session lost"); }, []);
  return data ? <main className="p-4"><UsersView user={data.user} onAuthError={onAuthError} /></main> : null;
}
export default function Fixture() {
  const [client] = React.useState(() => new QueryClient());
  return <QueryClientProvider client={client}><View /></QueryClientProvider>;
}
