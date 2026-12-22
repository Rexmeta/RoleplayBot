import { useEffect, useRef } from "react";
import { useLocation, useSearch } from "wouter";

export type CreateKind = "scenario" | "ai-scenario" | "culture" | "persona" | "criteria" | "organization";

/**
 * Opens a create dialog once when the URL carries `?create=<kind>` (set by the sidebar "new" menu),
 * then removes the parameter so reloading or navigating back does not reopen it.
 */
export function useCreateRequest(kind: CreateKind, open: () => void, ready = true) {
  const search = useSearch();
  const [location, navigate] = useLocation();
  const openRef = useRef(open);
  openRef.current = open;

  useEffect(() => {
    const params = new URLSearchParams(search);
    if (!ready || params.get("create") !== kind) return;
    params.delete("create");
    const rest = params.toString();
    navigate(rest ? `${location}?${rest}` : location, { replace: true });
    openRef.current();
  }, [search, ready, kind, location, navigate]);
}
