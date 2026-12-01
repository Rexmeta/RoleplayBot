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
  pending: "승인 대기",
  approved: "승인됨",
  rejected: "반려됨",
  suspended: "사용 중지",
};

function errorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message.replace(/^\d{3}:\s*/, "") : "";
  try {
    const body = JSON.parse(raw);
    return body.message || body.error || raw;
  } catch {
    return raw || "요청을 처리하지 못했습니다.";
  }
}


function ScenarioPoolCard() {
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
      toast({ title: "선택 가능 범위를 저장했습니다", description: res.trimmedAccounts ? `범위를 벗어난 선택을 정리한 회원: ${res.trimmedAccounts}명` : undefined });
    },
    onError: (e) => toast({ title: "저장 실패", description: errorMessage(e), variant: "destructive" }),
  });

  return (
    <Card data-testid="card-integration-scenario-pool">
      <CardHeader>
        <CardTitle>회원이 선택할 수 있는 시나리오 범위</CardTitle>
        <CardDescription>기본값은 전체 시나리오입니다. 범위를 좁히면 회원이 이미 고른 시나리오와 발급된 키에서도 범위 밖 시나리오가 제외됩니다.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex gap-4 text-sm">
          <label className="flex items-center gap-2"><input type="radio" checked={currentMode === "all"} onChange={() => setMode("all")} />전체 시나리오</label>
          <label className="flex items-center gap-2"><input type="radio" checked={currentMode === "list"} onChange={() => setMode("list")} />지정한 시나리오만</label>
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
        <Button onClick={() => save.mutate()} disabled={save.isPending || (mode === null && ids === null)} data-testid="button-save-scenario-pool">저장</Button>
      </CardContent>
    </Card>
  );
}

export function IntegrationDeveloperManager() {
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
      toast({ title: "저장했습니다", description: res.revokedKeys ? `사용 중이던 키 ${res.revokedKeys}개를 폐기했습니다.` : undefined });
      setTarget(null);
    },
    onError: (e) => toast({ title: "저장 실패", description: errorMessage(e), variant: "destructive" }),
  });

  return (
    <div className="space-y-6">
    <ScenarioPoolCard />
    <Card data-testid="card-integration-developers">
      <CardHeader>
        <CardTitle>외부 서비스 연동 신청</CardTitle>
        <CardDescription>가입 시 신청한 외부 서비스 담당자를 승인합니다. 승인된 담당자는 아래 '선택 가능 범위' 안에서 시나리오를 직접 고르고 본인 키를 만듭니다.</CardDescription>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
        ) : rows.length === 0 ? (
          <p className="text-sm text-slate-500">신청 내역이 없습니다.</p>
        ) : (
          <ul className="divide-y rounded-md border">
            {rows.map((r) => (
              <li key={r.userId} className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm" data-testid={`row-integration-${r.userId}`}>
                <div className="space-y-0.5">
                  <p className="font-medium text-slate-800">{r.serviceName} <Badge variant="outline" className="ml-1">{STATUS_TEXT[r.status]}</Badge></p>
                  <p className="text-xs text-slate-500">{r.userName} · {r.email}</p>
                  {r.purpose && <p className="text-xs text-slate-600 max-w-xl">{r.purpose}</p>}
                  <p className="text-xs text-slate-500">선택한 시나리오 {r.allowedScenarioIds.length}개 · 사용 중인 키 {r.activeKeyCount}/{r.maxActiveKeys}개</p>
                </div>
                <Button size="sm" variant="outline" onClick={() => open(r)} data-testid={`button-review-${r.userId}`}>검토</Button>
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
              <Label htmlFor="max-keys">동시에 쓸 수 있는 키 수</Label>
              <Input id="max-keys" type="number" min={1} max={20} value={maxKeys} onChange={(e) => setMaxKeys(Math.max(1, Math.min(20, Number(e.target.value) || 1)))} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="review-note">메모 (신청자에게 표시)</Label>
              <Input id="review-note" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
            </div>
          </div>
          <DialogFooter className="flex-wrap gap-2">
            {target?.status !== "approved" && (
              <Button disabled={review.isPending} onClick={() => review.mutate({ status: "approved" })} data-testid="button-approve-integration">승인</Button>
            )}
            {target?.status === "approved" && (
              <Button disabled={review.isPending} onClick={() => review.mutate({})} data-testid="button-save-integration">설정 저장</Button>
            )}
            {target?.status === "approved" ? (
              <Button variant="destructive" disabled={review.isPending} onClick={() => review.mutate({ status: "suspended" })}>사용 중지 (키 모두 폐기)</Button>
            ) : target?.status === "pending" ? (
              <Button variant="destructive" disabled={review.isPending} onClick={() => review.mutate({ status: "rejected" })}>반려</Button>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
    </div>
  );
}
