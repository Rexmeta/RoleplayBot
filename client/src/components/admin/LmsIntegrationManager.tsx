import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Copy, Download, GraduationCap, Package, Plus, RefreshCw, RotateCcw, Trash2 } from "lucide-react";

interface LmsToolConfig {
  baseUrl: string;
  oidcLoginUrl: string;
  launchUrl: string;
  jwksUrl: string;
}

interface LtiPlatform {
  id: string;
  name: string;
  issuer: string;
  clientId: string;
  deploymentId: string | null;
  authLoginUrl: string;
  authTokenUrl: string;
  jwksUrl: string;
  defaultScenarioId: string | null;
  passingScore: number;
  allowedOrigins: string[];
  isActive: boolean;
  createdAt: string;
}

interface ScormPackageItem {
  id: string;
  name: string;
  scenarioId: string;
  personaId: string | null;
  scormVersion: "1.2" | "2004_3rd" | "2004_4th";
  passingScore: number;
  language: string;
  difficulty: number;
  isActive: boolean;
  createdAt: string;
}

interface LmsLaunchItem {
  id: string;
  protocol: "lti13" | "scorm12" | "scorm2004";
  scenarioId: string;
  lmsUserName: string | null;
  lmsUserId: string | null;
  status: string;
  scoreRaw: number | null;
  scoreMax: number;
  passed: boolean | null;
  passingScore: number;
  passbackStatus: string;
  passbackError: string | null;
  passbackAttempts: number;
  createdAt: string;
  completedAt: string | null;
}

export function LmsIntegrationManager() {
  const { toast } = useToast();

  const { data: config } = useQuery<LmsToolConfig>({
    queryKey: ["/api/admin/lms/config"],
  });

  const { data: platformsData } = useQuery<{ platforms: LtiPlatform[] }>({
    queryKey: ["/api/admin/lms/platforms"],
  });

  const { data: packagesData } = useQuery<{ packages: ScormPackageItem[] }>({
    queryKey: ["/api/admin/lms/scorm-packages"],
  });

  const { data: launchesData, refetch: refetchLaunches, isFetching: launchesFetching } = useQuery<{ launches: LmsLaunchItem[] }>({
    queryKey: ["/api/admin/lms/launches"],
  });

  const { data: scenariosData } = useQuery<any[]>({
    queryKey: ["/api/scenarios"],
  });

  const scenarios = Array.isArray(scenariosData) ? scenariosData : [];
  const platforms = platformsData?.platforms ?? [];
  const packages = packagesData?.packages ?? [];
  const launches = launchesData?.launches ?? [];

  // LTI Platform form state
  const [pName, setPName] = useState("");
  const [pIssuer, setPIssuer] = useState("");
  const [pClientId, setPClientId] = useState("");
  const [pDeploymentId, setPDeploymentId] = useState("");
  const [pAuthLoginUrl, setPAuthLoginUrl] = useState("");
  const [pAuthTokenUrl, setPAuthTokenUrl] = useState("");
  const [pJwksUrl, setPJwksUrl] = useState("");
  const [pScenarioId, setPScenarioId] = useState("");
  const [pPassingScore, setPPassingScore] = useState("70");

  // SCORM Package form state
  const [sName, setSName] = useState("");
  const [sScenarioId, setSScenarioId] = useState("");
  const [sVersion, setSVersion] = useState<"1.2" | "2004_3rd" | "2004_4th">("1.2");
  const [sPassingScore, setSPassingScore] = useState("70");
  const [sLanguage, setSLanguage] = useState("ko");

  const copyText = (label: string, value: string) => {
    navigator.clipboard.writeText(value).then(() => {
      toast({ title: `${label} 복사됨`, description: value });
    }).catch(() => {});
  };

  const createPlatformMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/admin/lms/platforms", {
        name: pName.trim(),
        issuer: pIssuer.trim(),
        clientId: pClientId.trim(),
        deploymentId: pDeploymentId.trim() || null,
        authLoginUrl: pAuthLoginUrl.trim(),
        authTokenUrl: pAuthTokenUrl.trim(),
        jwksUrl: pJwksUrl.trim(),
        defaultScenarioId: pScenarioId || null,
        passingScore: Number(pPassingScore) || 70,
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/lms/platforms"] });
      setPName("");
      setPIssuer("");
      setPClientId("");
      setPDeploymentId("");
      setPAuthLoginUrl("");
      setPAuthTokenUrl("");
      setPJwksUrl("");
      toast({ title: "LTI 1.3 플랫폼이 등록되었습니다." });
    },
    onError: (err: any) => {
      toast({ title: "플랫폼 등록 실패", description: err.message, variant: "destructive" });
    },
  });

  const deletePlatformMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/admin/lms/platforms/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/lms/platforms"] });
      toast({ title: "LTI 플랫폼을 삭제했습니다." });
    },
  });

  const createScormMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/admin/lms/scorm-packages", {
        name: sName.trim(),
        scenarioId: sScenarioId,
        scormVersion: sVersion,
        passingScore: Number(sPassingScore) || 70,
        language: sLanguage,
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/lms/scorm-packages"] });
      setSName("");
      toast({ title: "SCORM 패키지가 생성되었습니다.", description: "목록에서 ZIP 파일을 다운로드해 LMS에 업로드하세요." });
    },
    onError: (err: any) => {
      toast({ title: "SCORM 패키지 생성 실패", description: err.message, variant: "destructive" });
    },
  });

  const deleteScormMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/admin/lms/scorm-packages/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/lms/scorm-packages"] });
      toast({ title: "SCORM 패키지를 삭제했습니다." });
    },
  });

  const retryPassbackMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("POST", `/api/admin/lms/launches/${id}/retry-passback`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/lms/launches"] });
      toast({ title: "LTI 성적 재전송 성공" });
    },
    onError: (err: any) => {
      toast({ title: "성적 재전송 실패", description: err.message, variant: "destructive" });
    },
  });

  const protocolLabel = (p: string) => {
    if (p === "lti13") return "LTI 1.3";
    if (p === "scorm12") return "SCORM 1.2";
    return "SCORM 2004";
  };

  return (
    <div className="space-y-6">
      <Tabs defaultValue="lti" className="space-y-4">
        <TabsList>
          <TabsTrigger value="lti" className="gap-1.5">
            <GraduationCap className="h-4 w-4" />
            LTI 1.3 연동
          </TabsTrigger>
          <TabsTrigger value="scorm" className="gap-1.5">
            <Package className="h-4 w-4" />
            SCORM 1.2 / 2004 패키지
          </TabsTrigger>
          <TabsTrigger value="launches" className="gap-1.5">
            <RefreshCw className="h-4 w-4" />
            실시간 점수·완료 이력 ({launches.length})
          </TabsTrigger>
        </TabsList>

        {/* ── LTI 1.3 Tab ── */}
        <TabsContent value="lti" className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">RoleplayX LTI 1.3 툴 설정 정보</CardTitle>
              <CardDescription>
                Canvas, Moodle, Blackboard, Brightspace 등 LMS의 외부 도구(LTI 1.3) 등록 화면에 아래 주소를 입력하세요.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {[
                { label: "OIDC Login URL", value: config?.oidcLoginUrl || "" },
                { label: "Target Link / Redirect URI", value: config?.launchUrl || "" },
                { label: "Public JWKS URL", value: config?.jwksUrl || "" },
              ].map((row) => (
                <div key={row.label} className="flex items-center gap-2">
                  <Label className="w-48 text-xs text-muted-foreground shrink-0">{row.label}</Label>
                  <Input value={row.value} readOnly className="font-mono text-xs" />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => copyText(row.label, row.value)}
                    disabled={!row.value}
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">LTI 1.3 LMS 플랫폼 등록</CardTitle>
              <CardDescription>
                LMS에서 발급받은 Issuer, Client ID, OIDC/Token/JWKS 엔드포인트를 등록하면 실시간 AGS 성적 전송이 활성화됩니다.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <Label className="text-xs">플랫폼 이름</Label>
                  <Input value={pName} onChange={(e) => setPName(e.target.value)} placeholder="예: 사내 Moodle LMS" />
                </div>
                <div>
                  <Label className="text-xs">Issuer (iss)</Label>
                  <Input value={pIssuer} onChange={(e) => setPIssuer(e.target.value)} placeholder="https://lms.example.com" />
                </div>
                <div>
                  <Label className="text-xs">Client ID</Label>
                  <Input value={pClientId} onChange={(e) => setPClientId(e.target.value)} placeholder="LMS에서 발급한 Client ID" />
                </div>
                <div>
                  <Label className="text-xs">Deployment ID (선택)</Label>
                  <Input value={pDeploymentId} onChange={(e) => setPDeploymentId(e.target.value)} placeholder="비워두면 모든 배포 허용" />
                </div>
                <div>
                  <Label className="text-xs">OIDC Authentication URL</Label>
                  <Input value={pAuthLoginUrl} onChange={(e) => setPAuthLoginUrl(e.target.value)} placeholder="https://lms.example.com/mod/lti/auth.php" />
                </div>
                <div>
                  <Label className="text-xs">OAuth2 Access Token URL (AGS 성적 전송용)</Label>
                  <Input value={pAuthTokenUrl} onChange={(e) => setPAuthTokenUrl(e.target.value)} placeholder="https://lms.example.com/mod/lti/token.php" />
                </div>
                <div>
                  <Label className="text-xs">Platform JWKS URL</Label>
                  <Input value={pJwksUrl} onChange={(e) => setPJwksUrl(e.target.value)} placeholder="https://lms.example.com/mod/lti/certs.php" />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label className="text-xs">기본 시나리오</Label>
                    <Select value={pScenarioId} onValueChange={setPScenarioId}>
                      <SelectTrigger><SelectValue placeholder="시나리오 선택" /></SelectTrigger>
                      <SelectContent>
                        {scenarios.map((s: any) => (
                          <SelectItem key={s.id} value={s.id}>{s.title || s.id}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label className="text-xs">합격 기준(점)</Label>
                    <Input type="number" min={0} max={100} value={pPassingScore} onChange={(e) => setPPassingScore(e.target.value)} />
                  </div>
                </div>
              </div>
              <Button
                onClick={() => createPlatformMutation.mutate()}
                disabled={createPlatformMutation.isPending || !pName || !pIssuer || !pClientId || !pAuthLoginUrl || !pAuthTokenUrl || !pJwksUrl}
              >
                <Plus className="h-4 w-4 mr-1.5" />
                플랫폼 등록
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">등록된 LTI 1.3 플랫폼 ({platforms.length})</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>이름</TableHead>
                    <TableHead>Issuer</TableHead>
                    <TableHead>Client ID</TableHead>
                    <TableHead>합격 기준</TableHead>
                    <TableHead className="text-right">관리</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {platforms.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="text-center text-sm text-muted-foreground py-8">
                        등록된 LTI 1.3 플랫폼이 없습니다.
                      </TableCell>
                    </TableRow>
                  ) : (
                    platforms.map((p) => (
                      <TableRow key={p.id}>
                        <TableCell className="font-medium">{p.name}</TableCell>
                        <TableCell className="font-mono text-xs">{p.issuer}</TableCell>
                        <TableCell className="font-mono text-xs">{p.clientId}</TableCell>
                        <TableCell>{p.passingScore}점</TableCell>
                        <TableCell className="text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => deletePlatformMutation.mutate(p.id)}
                          >
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ── SCORM 1.2 / 2004 Tab ── */}
        <TabsContent value="scorm" className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">SCORM 1.2 / 2004 패키지 생성</CardTitle>
              <CardDescription>
                시나리오별 SCORM ZIP 패키지를 다운로드해 어떤 LMS에도 바로 업로드할 수 있습니다. 학습 완료 시 AI 점수와 합격/이수 상태가 실시간으로 LMS에 기록됩니다.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <Label className="text-xs">패키지 이름</Label>
                  <Input value={sName} onChange={(e) => setSName(e.target.value)} placeholder="예: 고객 클레임 대응 훈련" />
                </div>
                <div>
                  <Label className="text-xs">시나리오</Label>
                  <Select value={sScenarioId} onValueChange={setSScenarioId}>
                    <SelectTrigger><SelectValue placeholder="시나리오 선택" /></SelectTrigger>
                    <SelectContent>
                      {scenarios.map((s: any) => (
                        <SelectItem key={s.id} value={s.id}>{s.title || s.id}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="text-xs">SCORM 버전</Label>
                  <Select value={sVersion} onValueChange={(v) => setSVersion(v as any)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="1.2">SCORM 1.2</SelectItem>
                      <SelectItem value="2004_3rd">SCORM 2004 (3rd Edition)</SelectItem>
                      <SelectItem value="2004_4th">SCORM 2004 (4th Edition)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label className="text-xs">합격 기준(점)</Label>
                    <Input type="number" min={0} max={100} value={sPassingScore} onChange={(e) => setSPassingScore(e.target.value)} />
                  </div>
                  <div>
                    <Label className="text-xs">언어</Label>
                    <Select value={sLanguage} onValueChange={setSLanguage}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="ko">한국어</SelectItem>
                        <SelectItem value="en">English</SelectItem>
                        <SelectItem value="ja">日本語</SelectItem>
                        <SelectItem value="zh">中文</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>
              <Button
                onClick={() => createScormMutation.mutate()}
                disabled={createScormMutation.isPending || !sName || !sScenarioId}
              >
                <Plus className="h-4 w-4 mr-1.5" />
                SCORM 패키지 생성
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">생성된 SCORM 패키지 ({packages.length})</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>이름</TableHead>
                    <TableHead>버전</TableHead>
                    <TableHead>합격 기준</TableHead>
                    <TableHead>언어</TableHead>
                    <TableHead className="text-right">ZIP 다운로드 / 삭제</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {packages.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="text-center text-sm text-muted-foreground py-8">
                        생성된 SCORM 패키지가 없습니다.
                      </TableCell>
                    </TableRow>
                  ) : (
                    packages.map((pkg) => (
                      <TableRow key={pkg.id}>
                        <TableCell className="font-medium">{pkg.name}</TableCell>
                        <TableCell>
                          <Badge variant="outline">
                            {pkg.scormVersion === "1.2"
                              ? "SCORM 1.2"
                              : pkg.scormVersion === "2004_4th"
                                ? "SCORM 2004 4th"
                                : "SCORM 2004 3rd"}
                          </Badge>
                        </TableCell>
                        <TableCell>{pkg.passingScore}점</TableCell>
                        <TableCell>{pkg.language}</TableCell>
                        <TableCell className="text-right space-x-1">
                          <Button variant="outline" size="sm" asChild>
                            <a href={`/api/admin/lms/scorm-packages/${pkg.id}/download`} download>
                              <Download className="h-3.5 w-3.5 mr-1" />
                              ZIP
                            </a>
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => deleteScormMutation.mutate(pkg.id)}
                          >
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ── Launches & Real-Time Passback Tab ── */}
        <TabsContent value="launches" className="space-y-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-base">LMS 실행 및 실시간 점수 전송 이력</CardTitle>
                <CardDescription>LTI 1.3(AGS) 및 SCORM 런타임으로 실행된 학습자의 점수와 완료 상태입니다.</CardDescription>
              </div>
              <Button variant="outline" size="sm" onClick={() => refetchLaunches()} disabled={launchesFetching}>
                <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${launchesFetching ? "animate-spin" : ""}`} />
                새로고침
              </Button>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>방식</TableHead>
                    <TableHead>학습자</TableHead>
                    <TableHead>상태</TableHead>
                    <TableHead>AI 점수</TableHead>
                    <TableHead>성적 전송</TableHead>
                    <TableHead className="text-right">재전송</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {launches.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} className="text-center text-sm text-muted-foreground py-8">
                        아직 LMS에서 실행된 이력이 없습니다.
                      </TableCell>
                    </TableRow>
                  ) : (
                    launches.map((item) => (
                      <TableRow key={item.id}>
                        <TableCell>
                          <Badge variant="secondary">{protocolLabel(item.protocol)}</Badge>
                        </TableCell>
                        <TableCell className="text-sm">{item.lmsUserName || item.lmsUserId || "-"}</TableCell>
                        <TableCell>
                          <Badge variant={item.status === "completed" ? "default" : "outline"}>
                            {item.status === "completed" ? "완료" : "진행 중"}
                          </Badge>
                        </TableCell>
                        <TableCell className="font-medium">
                          {item.scoreRaw !== null ? (
                            <span className={item.passed ? "text-emerald-600" : "text-red-600"}>
                              {item.scoreRaw} / {item.scoreMax} ({item.passed ? "합격" : "미달"})
                            </span>
                          ) : (
                            <span className="text-muted-foreground">-</span>
                          )}
                        </TableCell>
                        <TableCell className="text-xs">
                          {item.protocol === "lti13" ? (
                            <span
                              className={
                                item.passbackStatus === "sent"
                                  ? "text-emerald-600"
                                  : item.passbackStatus === "failed"
                                    ? "text-destructive"
                                    : "text-muted-foreground"
                              }
                              title={item.passbackError || undefined}
                            >
                              {item.passbackStatus}
                            </span>
                          ) : (
                            <span className="text-muted-foreground">SCORM 브리지 실시간 기록</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          {item.protocol === "lti13" && item.status === "completed" && item.passbackStatus !== "sent" && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => retryPassbackMutation.mutate(item.id)}
                              disabled={retryPassbackMutation.isPending}
                            >
                              <RotateCcw className="h-3.5 w-3.5 mr-1" />
                              재전송
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
