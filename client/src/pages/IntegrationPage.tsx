import { useState } from "react";
import { Link } from "wouter";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowLeft, Check, Copy, KeyRound, Loader2, Plug, ShieldOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { AGENT_API_BASE, PRODUCTION_ORIGIN } from "@/lib/integrationInfo";

interface Account {
  userId: string;
  serviceName: string;
  purpose: string;
  status: "pending" | "approved" | "rejected" | "suspended";
  maxActiveKeys: number;
  reviewNote: string | null;
}

interface ApiKeyRow {
  id: string;
  name: string;
  keyPrefix: string;
  allowedOrigins: string[];
  isActive: boolean;
  expiresAt: string | null;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

const STATUS_LABEL: Record<Account["status"], { text: string; className: string }> = {
  pending: { text: "승인 대기", className: "bg-amber-100 text-amber-800" },
  approved: { text: "승인됨", className: "bg-green-100 text-green-800" },
  rejected: { text: "반려됨", className: "bg-red-100 text-red-800" },
  suspended: { text: "사용 중지", className: "bg-red-100 text-red-800" },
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

function CodeBlock({ code, testId }: { code: string; testId: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="relative">
      <pre className="bg-slate-900 text-slate-100 text-xs rounded-lg p-3 pr-12 overflow-x-auto whitespace-pre-wrap break-all" data-testid={testId}>{code}</pre>
      <Button type="button" variant="ghost" size="icon" onClick={copy} aria-label="복사" className="absolute top-1 right-1 h-8 w-8 text-slate-300 hover:text-white hover:bg-slate-700">
        {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
      </Button>
    </div>
  );
}

function ApplyForm() {
  const { toast } = useToast();
  const [serviceName, setServiceName] = useState("");
  const [purpose, setPurpose] = useState("");
  const apply = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/integration/apply", { serviceName: serviceName.trim(), purpose: purpose.trim() })).json(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/integration/me"] });
      toast({ title: "신청이 접수되었습니다", description: "관리자 승인 후 API 키를 만들 수 있습니다." });
    },
    onError: (e) => toast({ title: "신청 실패", description: errorMessage(e), variant: "destructive" }),
  });
  return (
    <Card data-testid="card-integration-apply">
      <CardHeader>
        <CardTitle>외부 서비스 연동 신청</CardTitle>
        <CardDescription>신청 후 관리자가 승인하면 API 키를 만들 수 있습니다.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="space-y-1">
          <Label htmlFor="apply-service">연동할 서비스 이름 *</Label>
          <Input id="apply-service" value={serviceName} maxLength={100} onChange={(e) => setServiceName(e.target.value)} data-testid="input-apply-service" />
        </div>
        <div className="space-y-1">
          <Label htmlFor="apply-purpose">사용 목적 (선택)</Label>
          <Textarea id="apply-purpose" rows={3} value={purpose} maxLength={1000} onChange={(e) => setPurpose(e.target.value)} data-testid="input-apply-purpose" />
        </div>
        <Button onClick={() => apply.mutate()} disabled={!serviceName.trim() || apply.isPending} data-testid="button-apply-integration">
          {apply.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
          신청하기
        </Button>
      </CardContent>
    </Card>
  );
}

function ScenarioPicker() {
  const { toast } = useToast();
  const { data, isLoading } = useQuery<{ scenarios: { id: string; title: string }[]; selectedIds: string[]; included: { id: string; title: string }[] }>({
    queryKey: ["/api/integration/scenarios"],
  });
  const [selected, setSelected] = useState<string[] | null>(null);
  const current = selected ?? data?.selectedIds ?? [];
  const scenarios = data?.scenarios ?? [];
  const dirty = selected !== null;

  const save = useMutation({
    mutationFn: async () => (await apiRequest("PUT", "/api/integration/scenarios", { scenarioIds: current })).json(),
    onSuccess: () => {
      setSelected(null);
      queryClient.invalidateQueries({ queryKey: ["/api/integration/scenarios"] });
      queryClient.invalidateQueries({ queryKey: ["/api/integration/keys"] });
      toast({ title: "사용할 시나리오를 저장했습니다", description: "이미 만든 키에도 바로 적용됩니다." });
    },
    onError: (e) => toast({ title: "저장 실패", description: errorMessage(e), variant: "destructive" }),
  });

  const toggle = (id: string, checked: boolean) =>
    setSelected(checked ? Array.from(new Set([...current, id])) : current.filter((x) => x !== id));

  return (
    <Card data-testid="card-integration-scenarios">
      <CardHeader>
        <CardTitle>연동에 사용할 시나리오</CardTitle>
        <CardDescription>기본 제공 시나리오 외에 더 쓰고 싶은 시나리오를 고르세요. 내 조직에 사용 권한이 있고 관리자가 허용한 시나리오만 보입니다.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {!isLoading && (data?.included.length ?? 0) > 0 && (
          <div className="rounded-md bg-indigo-50 p-3 text-sm text-indigo-900" data-testid="list-included-scenarios">
            <p className="font-medium">기본 제공 시나리오 {data!.included.length}개 (모든 외부 연결에 자동 포함)</p>
            <ul className="mt-1 list-disc pl-5 space-y-0.5 text-indigo-800">
              {data!.included.map((sc) => <li key={sc.id}>{sc.title}</li>)}
            </ul>
          </div>
        )}
        {isLoading ? (
          <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
        ) : scenarios.length === 0 ? (
          <p className="text-sm text-slate-500">조직 권한으로 추가 선택할 수 있는 시나리오가 없습니다. 기본 제공 시나리오는 그대로 사용할 수 있습니다.</p>
        ) : (
          <>
            <div className="flex items-center justify-between text-sm text-slate-600">
              <span>{current.length}개 선택 / 전체 {scenarios.length}개</span>
              <div className="flex gap-2">
                <Button type="button" size="sm" variant="ghost" onClick={() => setSelected(scenarios.map((sc) => sc.id))}>전체 선택</Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setSelected([])}>선택 해제</Button>
              </div>
            </div>
            <div className="max-h-64 overflow-y-auto rounded-md border p-2 space-y-1" data-testid="list-integration-scenarios">
              {scenarios.map((sc) => (
                <label key={sc.id} className="flex items-center gap-2 text-sm py-0.5">
                  <Checkbox checked={current.includes(sc.id)} onCheckedChange={(c) => toggle(sc.id, c === true)} />
                  <span>{sc.title}</span>
                </label>
              ))}
            </div>
            <Button onClick={() => save.mutate()} disabled={!dirty || save.isPending} data-testid="button-save-scenarios">
              {save.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              선택 저장
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function KeyManager({ account }: { account: Account }) {
  const { toast } = useToast();
  const [name, setName] = useState("");
  const [origins, setOrigins] = useState("");
  const [newKey, setNewKey] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<ApiKeyRow | null>(null);

  const { data, isLoading } = useQuery<{ keys: ApiKeyRow[]; allowedScenarioCount: number }>({
    queryKey: ["/api/integration/keys"],
  });
  const keys = data?.keys ?? [];
  const live = keys.filter((k) => k.isActive && (!k.expiresAt || new Date(k.expiresAt) > new Date()));
  const atLimit = live.length >= account.maxActiveKeys;
  const approved = account.status === "approved";
  

  const create = useMutation({
    mutationFn: async () => {
      const allowedOrigins = origins.split(/[\s,]+/).map((o) => o.trim()).filter(Boolean);
      return (await apiRequest("POST", "/api/integration/keys", { name: name.trim(), allowedOrigins })).json();
    },
    onSuccess: (res) => {
      setNewKey(res.apiKey);
      setName("");
      setOrigins("");
      queryClient.invalidateQueries({ queryKey: ["/api/integration/keys"] });
    },
    onError: (e) => toast({ title: "키 생성 실패", description: errorMessage(e), variant: "destructive" }),
  });

  const revoke = useMutation({
    mutationFn: async (id: string) => (await apiRequest("POST", `/api/integration/keys/${id}/revoke`, {})).json(),
    onSuccess: () => {
      setRevokeTarget(null);
      queryClient.invalidateQueries({ queryKey: ["/api/integration/keys"] });
      toast({ title: "키를 폐기했습니다" });
    },
    onError: (e) => toast({ title: "폐기 실패", description: errorMessage(e), variant: "destructive" }),
  });

  return (
    <>
      <Card data-testid="card-integration-keys">
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><KeyRound className="h-5 w-5" />내 API 키</CardTitle>
          <CardDescription>사용 중인 키 {live.length} / {account.maxActiveKeys}개. 키 원문은 만들 때 한 번만 보여 줍니다.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="key-name">키 이름 *</Label>
              <Input id="key-name" value={name} maxLength={200} placeholder="예: 운영 서버" onChange={(e) => setName(e.target.value)} data-testid="input-key-name" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="key-origins">허용 사이트 주소 (선택)</Label>
              <Input id="key-origins" value={origins} placeholder="https://game.example.com" onChange={(e) => setOrigins(e.target.value)} data-testid="input-key-origins" />
            </div>
          </div>
          <p className="text-xs text-slate-500">허용 사이트 주소는 롤플레이 화면을 내 웹페이지에 넣어 쓸 때만 필요합니다. 여러 개는 공백이나 쉼표로 구분하세요.</p>
          <Button onClick={() => create.mutate()} disabled={!name.trim() || create.isPending || atLimit || !approved} data-testid="button-create-key">
            {create.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            새 API 키 만들기
          </Button>
          {!approved && <p className="text-sm text-amber-700">관리자 승인 후에 키를 만들 수 있습니다.</p>}
          {atLimit && <p className="text-sm text-amber-700">사용 중인 키가 한도에 도달했습니다. 쓰지 않는 키를 폐기해 주세요.</p>}

          {isLoading ? (
            <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
          ) : keys.length === 0 ? (
            <p className="text-sm text-slate-500">아직 만든 키가 없습니다.</p>
          ) : (
            <ul className="divide-y rounded-md border" data-testid="list-integration-keys">
              {keys.map((k) => {
                const expired = !!k.expiresAt && new Date(k.expiresAt) <= new Date();
                const state = k.revokedAt ? "폐기됨" : expired ? "만료됨" : "사용 중";
                return (
                  <li key={k.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                    <div className="space-y-0.5">
                      <p className="font-medium text-slate-800">{k.name} <Badge variant="outline" className="ml-1">{state}</Badge></p>
                      <p className="text-xs text-slate-500 font-mono">{k.keyPrefix}…</p>
                      <p className="text-xs text-slate-500">
                        만료 {k.expiresAt ? new Date(k.expiresAt).toLocaleDateString("ko-KR") : "없음"}
                        {k.lastUsedAt ? ` · 마지막 사용 ${new Date(k.lastUsedAt).toLocaleDateString("ko-KR")}` : " · 사용 기록 없음"}
                      </p>
                    </div>
                    {!k.revokedAt && (
                      <Button size="sm" variant="outline" onClick={() => setRevokeTarget(k)} data-testid={`button-revoke-${k.id}`}>
                        <ShieldOff className="h-4 w-4 mr-1" />폐기
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      <Dialog open={!!newKey} onOpenChange={(open) => !open && setNewKey(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>API 키가 만들어졌습니다</DialogTitle>
            <DialogDescription>지금 복사해 서버의 비밀 저장소에 보관하세요. 이 창을 닫으면 다시 볼 수 없습니다.</DialogDescription>
          </DialogHeader>
          {newKey && <CodeBlock code={newKey} testId="text-new-api-key" />}
          <DialogFooter><Button onClick={() => setNewKey(null)}>확인</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!revokeTarget} onOpenChange={(open) => !open && setRevokeTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>이 키를 폐기할까요?</DialogTitle>
            <DialogDescription>{revokeTarget?.name} 키를 쓰는 서비스는 즉시 호출이 거부되며 되돌릴 수 없습니다.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRevokeTarget(null)}>취소</Button>
            <Button variant="destructive" disabled={revoke.isPending} onClick={() => revokeTarget && revoke.mutate(revokeTarget.id)} data-testid="button-confirm-revoke">폐기</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export default function IntegrationPage() {
  const { data, isLoading } = useQuery<{ account: Account | null }>({ queryKey: ["/api/integration/me"] });
  const account = data?.account ?? null;
  const status = account ? STATUS_LABEL[account.status] : null;

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 to-blue-50">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-10">
        <div className="max-w-4xl mx-auto px-4 py-4 flex items-center gap-4">
          <Link href="/home">
            <Button variant="ghost" size="icon" aria-label="홈으로"><ArrowLeft className="h-5 w-5" /></Button>
          </Link>
          <h1 className="text-xl font-bold text-slate-800 flex items-center gap-2"><Plug className="h-5 w-5 text-indigo-600" />외부 서비스 연동</h1>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 py-8 space-y-6">
        {isLoading ? (
          <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
        ) : !account ? (
          <ApplyForm />
        ) : (
          <>
            <Card data-testid="card-integration-status">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  {account.serviceName}
                  {status && <Badge className={status.className} data-testid="badge-integration-status">{status.text}</Badge>}
                </CardTitle>
                <CardDescription>
                  {account.status === "pending" && "관리자가 신청을 검토하고 있습니다. 승인되면 이 페이지에서 API 키를 만들 수 있습니다."}
                  {account.status === "approved" && "승인되었습니다. 아래에서 API 키를 만들어 연동을 시작하세요."}
                  {(account.status === "rejected" || account.status === "suspended") && "현재 API 키를 만들 수 없습니다. 기존 키는 모두 폐기되었습니다."}
                </CardDescription>
              </CardHeader>
              {account.reviewNote && (
                <CardContent className="text-sm text-slate-600">관리자 메모: {account.reviewNote}</CardContent>
              )}
            </Card>
            <ScenarioPicker />
            <KeyManager account={account} />
          </>
        )}

        <Card data-testid="card-integration-guide">
          <CardHeader>
            <CardTitle>연결 가이드</CardTitle>
            <CardDescription>키를 만든 뒤 아래 순서로 연결하세요.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-sm text-slate-600">
            <div className="space-y-2">
              <p className="font-medium text-slate-800">1. Base URL</p>
              <CodeBlock code={AGENT_API_BASE} testId="code-guide-base-url" />
            </div>
            <div className="space-y-2">
              <p className="font-medium text-slate-800">2. 연결 확인 (서버에서 실행)</p>
              <CodeBlock code={`curl -H "Authorization: Bearer YOUR_API_KEY" \\\n  ${AGENT_API_BASE}/scenarios`} testId="code-guide-curl" />
              <p>시나리오 목록이 나오면 연결된 것입니다. 목록에는 관리자가 허용한 시나리오만 표시됩니다.</p>
            </div>
            <div className="space-y-2">
              <p className="font-medium text-slate-800">3. 롤플레이 시작과 결과 받기</p>
              <p>서버가 세션을 만들고 받은 플레이 링크를 사용자에게 보여 주면 롤플레이가 시작됩니다. 끝나면 결과를 조회해 서비스에 반영하세요. 키는 서버에만 보관하고 브라우저 코드에는 넣지 마세요.</p>
            </div>
            <div className="flex flex-wrap gap-4">
              <a className="text-blue-600 underline" href={`${PRODUCTION_ORIGIN}/api/v1/agent/integration-guide`} target="_blank" rel="noopener noreferrer">전체 연동 가이드</a>
              <a className="text-blue-600 underline" href={`${PRODUCTION_ORIGIN}/api/v1/agent/docs`} target="_blank" rel="noopener noreferrer">API 문서</a>
            </div>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
