import React, { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { AlertTriangle, Loader2, RefreshCw, Save } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { apiRequest, queryClient } from "@/lib/queryClient";

type Props = { scenarioId?: string };
type Policy = { allowed: boolean };
type Config = { enabled: boolean; service: "avatar-router"; contractReady: boolean; blockers: string[]; origin: string };

export function ScenarioLiveAvatarPolicy({ scenarioId }: Props) {
  const { t } = useTranslation();
  const policyKey = ["/api/live-avatar/scenarios", scenarioId ?? "", "policy"];
  const configKey = ["/api/live-avatar/config"];
  const policyQuery = useQuery<Policy>({
    queryKey: policyKey,
    enabled: Boolean(scenarioId),
    queryFn: async () => (await apiRequest("GET", `/api/live-avatar/scenarios/${encodeURIComponent(scenarioId!)}/policy`)).json(),
  });
  const configQuery = useQuery<Config>({
    queryKey: configKey,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    queryFn: async () => (await apiRequest("GET", "/api/live-avatar/config")).json(),
  });
  const [allowed, setAllowed] = useState(false);

  useEffect(() => {
    if (policyQuery.data) setAllowed(policyQuery.data.allowed);
  }, [policyQuery.data]);

  const savePolicy = useMutation({
    mutationFn: async () =>
      (await apiRequest("PUT", `/api/live-avatar/scenarios/${encodeURIComponent(scenarioId!)}/policy`, { allowed })).json() as Promise<Policy>,
    onSuccess: (policy) => {
      queryClient.setQueryData(policyKey, policy);
      queryClient.invalidateQueries({ queryKey: ["/api/live-avatar/conversations"] });
    },
  });
  const errorText = (_error: unknown) => t("admin.contentManagement.scenario.liveAvatarPolicy.requestFailed");

  return (
    <Card className="border-border/70">
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="text-base">{t("admin.contentManagement.scenario.liveAvatarPolicy.title")}</CardTitle>
            <CardDescription className="mt-1.5">
              {t("admin.contentManagement.scenario.liveAvatarPolicy.description")}
            </CardDescription>
          </div>
          {configQuery.data && (
            <Badge variant={configQuery.data.enabled ? "default" : "secondary"}>
              {configQuery.data.enabled
                ? t("admin.contentManagement.scenario.liveAvatarPolicy.globalEnabled")
                : t("admin.contentManagement.scenario.liveAvatarPolicy.globalDisabled")}
            </Badge>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          {t("admin.contentManagement.scenario.liveAvatarPolicy.durationNotice")}
        </p>
        {!scenarioId ? (
          <div className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
            {t("admin.contentManagement.scenario.liveAvatarPolicy.saveScenarioFirst")}
          </div>
        ) : policyQuery.isLoading ? (
          <div className="h-16 animate-pulse rounded-md bg-muted/70" aria-label={t("admin.contentManagement.scenario.liveAvatarPolicy.loading")} />
        ) : policyQuery.isError ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm">
            <span>{t("admin.contentManagement.scenario.liveAvatarPolicy.policyLoadFailed")} {errorText(policyQuery.error)}</span>
            <Button type="button" size="sm" variant="outline" onClick={() => policyQuery.refetch()}>
              <RefreshCw className="mr-2 h-4 w-4" />{t("admin.contentManagement.overrideUi.retry")}
            </Button>
          </div>
        ) : (
          <>
            {configQuery.isError && (
              <p role="alert" className="text-sm text-destructive">
                {t("admin.contentManagement.scenario.liveAvatarPolicy.globalConfigLoadFailed")} {errorText(configQuery.error)}
                <Button type="button" variant="link" size="sm" onClick={() => configQuery.refetch()}>{t("admin.contentManagement.overrideUi.retry")}</Button>
              </p>
            )}
            {configQuery.data && !configQuery.data.enabled && (
              <div className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/5 p-3 text-sm">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <p>{t("admin.contentManagement.scenario.liveAvatarPolicy.globalOffNote")}</p>
              </div>
            )}
            <div className="flex items-center justify-between gap-4 rounded-lg border bg-muted/20 p-4">
              <div>
                <p className="font-medium">{t("admin.contentManagement.scenario.liveAvatarPolicy.allowToggle")}</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {t("admin.contentManagement.scenario.liveAvatarPolicy.permissionHint")}
                </p>
              </div>
              <Switch
                checked={allowed}
                disabled={policyQuery.isLoading || policyQuery.isError || savePolicy.isPending}
                aria-label={t("admin.contentManagement.scenario.liveAvatarPolicy.allowToggle")}
                onCheckedChange={setAllowed}
              />
            </div>
            {savePolicy.isError && (
              <p role="alert" className="text-sm text-destructive">
                {t("admin.contentManagement.scenario.liveAvatarPolicy.policySaveFailed")} {errorText(savePolicy.error)}
              </p>
            )}
            <Button
              type="button"
              onClick={() => savePolicy.mutate()}
              disabled={!scenarioId || policyQuery.isLoading || policyQuery.isError || savePolicy.isPending || allowed === policyQuery.data?.allowed}
            >
              {savePolicy.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
              {savePolicy.isPending
                ? t("admin.contentManagement.scenario.liveAvatarPolicy.saving")
                : t("admin.contentManagement.scenario.liveAvatarPolicy.save")}
            </Button>
            {savePolicy.isSuccess && (
              <p role="status" className="text-sm text-muted-foreground">{t("admin.contentManagement.scenario.liveAvatarPolicy.saved")}</p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
