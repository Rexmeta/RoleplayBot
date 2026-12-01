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

export function IntegrationDeveloperManager() {
  const { toast } = useToast();
  const [target, setTarget] = useState<DeveloperRow | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [maxKeys, setMaxKeys] = useState(3);
  const [note, setNote] = useState("");

  const { data: rows = [], isLoading } = useQuery<DeveloperRow[]>({ queryKey: ["/api/admin/integration-developers"] });
  const { data: scenarios = [] } = useQuery<ScenarioOption[]>({ queryKey: ["/api/scenarios"], enabled: !!target });

  const open = (row: DeveloperRow) => {
    setTarget(row);
    setSelected(row.allowedScenarioIds);
    setMaxKeys(row.maxActiveKeys);
    setNote(row.reviewNote ?? "");
  };

  const review = useMutation({
    mutationFn: async (body: { status?: Status }) =>
      (await apiRequest("PATCH", `/api/admin/integration-developers/${target!.userId}`, {
        ...body,
        allowedScenarioIds: selected,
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

  const toggle = (id: string, checked: boolean) =>
    setSelected((prev) => (checked ? Array.from(new Set([...prev, id])) : prev.filter((x) => x !== id)));

  return (
    <Card data-testid="card-integration-developers">
      <CardHeader>
        <CardTitle>외부 서비스 연동 신청</CardTitle>
        <CardDescription>가입 시 신청한 외부 서비스 담당자를 승인하고 사용할 시나리오를 정합니다. 승인된 담당자는 본인 키를 직접 만들 수 있습니다.</CardDescription>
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
                  <p className="text-xs text-slate-500">시나리오 {r.allowedScenarioIds.length}개 · 사용 중인 키 {r.activeKeyCount}/{r.maxActiveKeys}개</p>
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
              <Label>사용할 수 있는 시나리오 ({selected.length}개 선택)</Label>
              <div className="max-h-48 overflow-y-auto rounded-md border p-2 space-y-1">
                {scenarios.map((s) => (
                  <label key={s.id} className="flex items-center gap-2 text-sm">
                    <Checkbox checked={selected.includes(s.id)} onCheckedChange={(c) => toggle(s.id, c === true)} />
                    <span>{s.title}</span>
                  </label>
                ))}
              </div>
            </div>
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
  );
}
