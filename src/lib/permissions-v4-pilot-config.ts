// This role is created only by disposable test fixtures, never by the users API.
// It survives enrollment removal so revocation cannot reactivate legacy permissions.
export const CRM_PILOT_ROLE = "crm_read_pilot_local";
export const CRM_PILOT_READ_KEY = "screen_opportunities";

export function rolePilotEnvironment(env: Readonly<Record<string, string | undefined>>): boolean {
  if (env.NODE_ENV !== "development" || env.NEXT_PUBLIC_PERMISSIONS_V4_PREVIEW !== "1" || env.PERMISSIONS_V4_LOCAL_ROLE_PILOT !== "1") return false;
  const local = (value?: string) => {
    if (!value) return false;
    try {
      const url = new URL(value);
      return (url.protocol === "postgresql:" || url.protocol === "postgres:") && url.hostname === "127.0.0.1" && url.pathname === "/contrack_permissions_pilot" && !url.search;
    } catch { return false; }
  };
  return local(env.DATABASE_URL) && local(env.DIRECT_URL);
}

export function crmPilotEnvironment(env: Readonly<Record<string, string | undefined>>): boolean {
  return env.PERMISSIONS_V4_LOCAL_CRM_PILOT === "1" && rolePilotEnvironment(env);
}
