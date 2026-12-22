import React from "react";
import { useMutation } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/queryClient";
import { LIVE_AVATAR_PREFLIGHT_BLOCKER_TEXT, liveAvatarPreflightSchema } from "@shared/avatar/liveAvatarPreflight";
import { useTranslation } from "react-i18next";

/** Deliberate action only: mounting settings never inspects remote assets. */
export function LiveAvatarPreflightPanel({ configured }: { configured: boolean }) {
  const { t } = useTranslation();
  const check = useMutation({
    mutationFn: async () => liveAvatarPreflightSchema.parse(
      await (await apiRequest("POST", "/api/live-avatar/runtime/preflight", {})).json(),
    ),
    retry: false,
  });
  // Hide historical success as soon as a recheck begins or fails.
  const result = configured && check.isSuccess ? check.data : undefined;
  return <div className="space-y-3 border-t pt-4" aria-label={t("adminConsole.preflight.title")}>
    <h4 className="text-sm font-medium">{t("adminConsole.preflight.title")}</h4>
    <p className="text-xs text-muted-foreground">
      {t("adminConsole.preflight.desc")}
    </p>
    <Button type="button" variant="outline" disabled={!configured || check.isPending} onClick={() => check.mutate()}>
      {check.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
      {check.isPending ? t("adminConsole.preflight.running") : t("adminConsole.preflight.run")}
    </Button>
    {check.isError && <p role="alert" className="text-sm text-destructive">
      {t("adminConsole.preflight.failed")}
    </p>}
    {result && <div className="space-y-2 rounded-md border p-3 text-sm" role="status">
      <p className="font-medium">{t("adminConsole.preflight.result")}</p>
      <p>{t("adminConsole.preflight.project", { projectName: result.projectName, projectId: result.projectId })}</p>
      <p>{t("adminConsole.preflight.checkedAt", { value: new Date(result.checkedAt).toLocaleString() })}</p>
      <p>{result.candidate
        ? t("adminConsole.preflight.candidate", { value: result.candidate.name.replace(/\b(Tavus|Anam)\b/gi, t("adminConsole.preflight.avatar")), assetId: result.candidate.assetId, value2: result.candidate.liveValidated ? t("adminConsole.preflight.verified") : t("adminConsole.preflight.unverified") })
        : t("adminConsole.preflight.noCandidate")}</p>
      {result.capacity && <p>
        {t("adminConsole.preflight.limits", { value: result.capacity.workerReady ? t("adminConsole.preflight.ready") : t("adminConsole.preflight.notReady"), cleanupPending: result.capacity.cleanupPending, userRemainingSeconds: result.capacity.userRemainingSeconds, globalRemainingSeconds: result.capacity.globalRemainingSeconds })}
      </p>}
      <p className="text-xs text-muted-foreground">{t("adminConsole.preflight.balanceUnknown")}</p>
      {result.missingScopes.length > 0 && <p>{t("adminConsole.preflight.missingScopes", { value: result.missingScopes.join(", ") })}</p>}
      <ul className="list-inside list-disc space-y-1 text-xs text-muted-foreground">
        {result.blockers.map(code => <li key={code}>{LIVE_AVATAR_PREFLIGHT_BLOCKER_TEXT[code] ?? code}</li>)}
      </ul>
      <p className="text-xs">{t("adminConsole.preflight.safety")}</p>
    </div>}
  </div>;
}
