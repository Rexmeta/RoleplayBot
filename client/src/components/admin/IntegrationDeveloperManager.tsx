import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useTranslation } from "react-i18next";
import i18n from "@/lib/i18n";

type Status = "pending" | "approved" | "rejected" | "suspended";

interface DeveloperRow {
  userId: string;
  email: string;
  userName: string;
  serviceName: string;
  purpose: string;
  status: Status;
  allowedScenarioIds: string[];
  maxActiveKeys: number;
  reviewNote: string | null;
  activeKeyCount: number;
  createdAt: string;
}

interface ScenarioOption {
  id: string;
  title: string;
}

const STATUS_TEXT: Record<Status, string> = {
  get pending() { return i18n.t("adminConsole.integration.pending"); },
  get approved() { return i18n.t("adminConsole.integration.approved"); },
  get rejected() { return i18n.t("adminConsole.integration.rejected"); },
  get suspended() { return i18n.t("adminConsole.integration.suspended"); },
};

function errorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message.replace(/^\d{3}:\s*/, "") : "";
  try {
    const body = JSON.parse(raw);
    return body.message || body.error || raw;
  } catch {
    return raw || i18n.t("adminConsole.integration.requestFailed");
  }
}


function ScenarioPoolCard() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { data } = useQuery<{ pool: { mode: "all" } | { mode: "list"; ids: string[] }; scenarios: ScenarioOption[] }>({
    queryKey: ["/api/admin/integration-developers/scenario-pool"],
  });
  const [mode, setMode] = useState<"all" | "list" | null>(null);
  const [ids, setIds] = useState<string[] | null>(null);
  const currentMode = mode ?? data?.pool.mode ?? "all";
  const currentIds = ids ?? (data?.pool.mode === "list" ? data.pool.ids : []);
  const scenarios = data?.scenarios ?? [];

  const save = useMutation({
    mutationFn: async () =>
      (await apiRequest("PUT", "/api/admin/integration-developers/scenario-pool", currentMode === "all" ? { mode: "all" } : { mode: "list", ids: currentIds })).json(),
    onSuccess: (res) => {
      setMode(null);
      setIds(null);
      queryClient.invalidateQueries({ queryKey: ["/api/admin/integration-developers/scenario-pool"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/integration-developers"] });
      toast({ title: t("adminConsole.integration.scopeSaved"), description: res.trimmedAccounts ? t("adminConsole.integration.trimmed", { trimmedAccounts: res.trimmedAccounts }) : undefined });
    },
    onError: (e) => toast({ title: t("adminConsole.integration.saveFailed"), description: errorMessage(e), variant: "destructive" }),
  });

  return (
    <Card data-testid="card-integration-scenario-pool">
      <CardHeader>
        <CardTitle>{t("adminConsole.integration.scopeTitle")}</CardTitle>
        <CardDescription>{t("adminConsole.integration.scopeDesc")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex gap-4 text-sm">
          <label className="flex items-center gap-2"><input type="radio" checked={currentMode === "all"} onChange={() => setMode("all")} />{t("adminConsole.integration.allScenarios")}</label>
          <label className="flex items-center gap-2"><input type="radio" checked={currentMode === "list"} onChange={() => setMode("list")} />{t("adminConsole.integration.selectedOnly")}</label>
        </div>
        {currentMode === "list" && (
          <div className="max-h-56 overflow-y-auto rounded-md border p-2 space-y-1">
            {scenarios.map((s) => (
              <label key={s.id} className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={currentIds.includes(s.id)}
                  onCheckedChange={(c) => setIds(c === true ? Array.from(new Set([...currentIds, s.id])) : currentIds.filter((x) => x !== s.id))}
                />
                <span>{s.title}</span>
              </label>
            ))}
          </div>
        )}
        <Button onClick={() => save.mutate()} disabled={save.isPending || (mode === null && ids === null)} data-testid="button-save-scenario-pool">{t("adminConsole.integration.save")}</Button>
      </CardContent>
    </Card>
  );
}

export function IntegrationDeveloperManager() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [target, setTarget] = useState<DeveloperRow | null>(null);
  const [maxKeys, setMaxKeys] = useState(3);
  const [note, setNote] = useState("");

  const { data: rows = [], isLoading } = useQuery<DeveloperRow[]>({ queryKey: ["/api/admin/integration-developers"] });

  const open = (row: DeveloperRow) => {
    setTarget(row);
    setMaxKeys(row.maxActiveKeys);
    setNote(row.reviewNote ?? "");
  };

  const review = useMutation({
    mutationFn: async (body: { status?: Status }) =>
      (await apiRequest("PATCH", `/api/admin/integration-developers/${target!.userId}`, {
        ...body,
        maxActiveKeys: maxKeys,
        reviewNote: note,
      })).json(),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/integration-developers"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/agent-keys"] });
      toast({ title: t("adminConsole.integration.saved"), description: res.revokedKeys ? t("adminConsole.integration.revokedKeys", { revokedKeys: res.revokedKeys }) : undefined });
      setTarget(null);
    },
    onError: (e) => toast({ title: t("adminConsole.integration.saveFailed"), description: errorMessage(e), variant: "destructive" }),
  });

  return (
    <div className="space-y-6">
    <ScenarioPoolCard />
    <Card data-testid="card-integration-developers">
      <CardHeader>
        <CardTitle>{t("adminConsole.integration.title")}</CardTitle>
        <CardDescription>{t("adminConsole.integration.intro")}</CardDescription>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
        ) : rows.length === 0 ? (
          <p className="text-sm text-slate-500">{t("adminConsole.integration.empty")}</p>
        ) : (
          <ul className="divide-y rounded-md border">
            {rows.map((r) => (
              <li key={r.userId} className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm" data-testid={`row-integration-${r.userId}`}>
                <div className="space-y-0.5">
                  <p className="font-medium text-slate-800">{r.serviceName} <Badge variant="outline" className="ml-1">{STATUS_TEXT[r.status]}</Badge></p>
                  <p className="text-xs text-slate-500">{r.userName} · {r.email}</p>
                  {r.purpose && <p className="text-xs text-slate-600 max-w-xl">{r.purpose}</p>}
                  <p className="text-xs text-slate-500">{t("adminConsole.integration.summary", { count: r.allowedScenarioIds.length, activeKeyCount: r.activeKeyCount, maxActiveKeys: r.maxActiveKeys })}</p>
                </div>
                <Button size="sm" variant="outline" onClick={() => open(r)} data-testid={`button-review-${r.userId}`}>{t("adminConsole.integration.review")}</Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      <Dialog open={!!target} onOpenChange={(o) => !o && setTarget(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{target?.serviceName}</DialogTitle>
            <DialogDescription>{target?.userName} · {target?.email}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1">
              <Label htmlFor="max-keys">{t("adminConsole.integration.maxKeys")}</Label>
              <Input id="max-keys" type="number" min={1} max={20} value={maxKeys} onChange={(e) => setMaxKeys(Math.max(1, Math.min(20, Number(e.target.value) || 1)))} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="review-note">{t("adminConsole.integration.memo")}</Label>
              <Input id="review-note" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
            </div>
          </div>
          <DialogFooter className="flex-wrap gap-2">
            {target?.status !== "approved" && (
              <Button disabled={review.isPending} onClick={() => review.mutate({ status: "approved" })} data-testid="button-approve-integration">{t("adminConsole.integration.approve")}</Button>
            )}
            {target?.status === "approved" && (
              <Button disabled={review.isPending} onClick={() => review.mutate({})} data-testid="button-save-integration">{t("adminConsole.duplex.save")}</Button>
            )}
            {target?.status === "approved" ? (
              <Button variant="destructive" disabled={review.isPending} onClick={() => review.mutate({ status: "suspended" })}>{t("adminConsole.integration.suspendAll")}</Button>
            ) : target?.status === "pending" ? (
              <Button variant="destructive" disabled={review.isPending} onClick={() => review.mutate({ status: "rejected" })}>{t("adminConsole.integration.reject")}</Button>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
    </div>
  );
}
