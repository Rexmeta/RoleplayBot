import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { useAuth } from "@/hooks/useAuth";
import { authFetchRaw } from "@/lib/authFetch";
import { Button } from "@/components/ui/button";
import {
  columns,
  headers,
  practiceTypes,
  issues,
  draftSchema,
  type Choice,
  type CompetencyRow,
  type StudioData,
} from "@shared/competency";
import {
  template,
  parseCells,
  readWorkbook,
} from "@/components/competency/workbook";

const field =
  "w-full rounded-lg border border-slate-300 bg-white p-2 text-sm text-slate-900 disabled:bg-slate-50";
const api = "/api/competency";
function sample(c: Choice): CompetencyRow {
  return {
    scenario: c.scenario,
    key: c.key,
    name: c.label,
    job: "",
    grade: "",
    competency: "",
    goal: "",
    example: "",
    target: 80,
    weight: 20,
    practice: "없음",
  };
}
export default function CompetencyStudio() {
  const { user } = useAuth();
  const { data, isPending, refetch } = useQuery<StudioData>({
    queryKey: [api, user?.id],
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const r = await authFetchRaw(api);
      if (!r.ok) throw Error();
      return r.json();
    },
  });
  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 text-slate-900">
      <div className="mx-auto max-w-6xl">
        <Link href="/admin" className="text-sm text-teal-800">
          ← 운영자 대시보드
        </Link>
        <h1 className="mt-5 text-3xl font-bold">Competency Studio</h1>
        <p className="mb-6 mt-2 text-sm text-slate-600">
          직무와 직급별 행동지표를 평가 기준에 연결합니다. 승인 후 시작한 코칭
          대화부터 적용됩니다.
        </p>
        {data ? (
          <Editor
            key={user?.id}
            data={data}
            reload={async () => {
              const result = await refetch();
              if (result.isError)
                throw Error("저장 결과를 새로고침해 확인하세요.");
            }}
          />
        ) : (
          <p role="status">
            {isPending
              ? "불러오는 중…"
              : "역량모델을 열 수 없습니다. 조직 권한과 기능 설정을 확인하세요."}
          </p>
        )}
      </div>
    </main>
  );
}
function Editor({
  data,
  reload,
}: {
  data: StudioData;
  reload: () => Promise<void>;
}) {
  const { choices, revisions } = data;
  const live = revisions.find((r) => r.publishedAt);
  const [selected, select] = useState(live?.id ?? revisions[0]?.id ?? "");
  const revision = revisions.find((r) => r.id === selected);
  const [rows, setRows] = useState<CompetencyRow[]>([]);
  const [title, setTitle] = useState("리더십 역량모델");
  const [base, setBase] = useState(live?.version ?? 0);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [index, setIndex] = useState(0);
  const [paste, setPaste] = useState("");
  const visible = revision?.rows ?? rows;
  const invalid = issues(visible, choices);
  const edit = !revision;
  const stale = (revision?.base ?? base) !== (live?.version ?? 0);
  function copy() {
    setRows(visible.map((r) => ({ ...r })));
    setTitle(revision?.title ?? title);
    setBase(live?.version ?? 0);
    select("");
    setNote("");
  }
  function replace(next: CompetencyRow[]) {
    if (
      rows.length &&
      !window.confirm("편집 중인 항목을 가져온 데이터로 교체할까요?")
    )
      return;
    setRows(next);
    setNote(next.length + "개 항목을 가져왔습니다. 저장 전에 확인하세요.");
  }
  async function act(fn: () => Promise<void>) {
    setBusy(true);
    setNote("");
    try {
      await fn();
    } catch (e) {
      setNote(e instanceof Error ? e.message : "작업을 완료하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }
  async function save() {
    const parsed = draftSchema.safeParse({ title, rows, base });
    if (edit && !parsed.success) {
      const issue = parsed.error.issues[0];
      throw Error(
        typeof issue.path[1] === "number"
          ? Number(issue.path[1]) +
              1 +
              "행 · " +
              String(issue.path[2]) +
              " 입력값을 확인하세요."
          : "모델명과 1~500개 항목을 확인하세요.",
      );
    }
    if (
      revision &&
      !window.confirm("조직 전체의 코칭 기준을 이 버전으로 교체할까요?")
    )
      return;
    const r = await authFetchRaw(
      api + (revision ? "/" + revision.id + "/publish" : "/drafts"),
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(revision ? {} : { title, rows, base }),
      },
    );
    if (!r.ok)
      throw Error(
        r.status === 409
          ? "기준이 변경되었습니다. 새로고침 후 최신 버전을 확인하세요."
          : "저장할 수 없습니다. 입력값과 권한을 확인하세요.",
      );
    const result = await r.json();
    await reload();
    select(revision?.id ?? result.id);
    setRows([]);
    setNote(
      revision
        ? "새 버전을 게시했습니다."
        : "초안을 저장했습니다. 다른 관리자의 승인이 필요합니다.",
    );
  }
  const canApprove =
    revision &&
    !revision.mine &&
    !revision.publishedAt &&
    data.canPublish &&
    !stale;
  return (
    <div className="grid gap-5 md:grid-cols-[220px_1fr]">
      <aside className="space-y-2">
        <p className="text-sm font-semibold">
          조직 역량모델 · {live ? "v" + live.version + " 운영 중" : "미게시"}
        </p>
        {revisions.map((r) => (
          <button
            disabled={busy}
            key={r.id}
            className={
              "w-full rounded-xl border p-3 text-left text-sm " +
              (r.id === selected ? "border-teal-700 bg-teal-50" : "bg-white")
            }
            onClick={() => {
              select(r.id);
              setNote("");
            }}
          >
            <span className="text-xs text-teal-800">
              v{r.version} ·{" "}
              {r.id === live?.id
                ? "운영 중"
                : r.publishedAt
                  ? "이전 버전"
                  : r.mine
                    ? "내 초안"
                    : "검토 대기"}
            </span>
            <div className="mt-1 font-medium">{r.title}</div>
          </button>
        ))}
        {rows.length > 0 && revision && (
          <Button variant="outline" onClick={() => select("")}>
            편집 중인 내용으로
          </Button>
        )}
      </aside>
      <div className="min-w-0 space-y-4">
        <div className="rounded-xl border bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {revision ? (
              <h2 className="text-xl font-semibold">{revision.title}</h2>
            ) : (
              <label className="grow text-xs">
                모델명
                <input
                  className={field}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </label>
            )}
            <div className="flex gap-2">
              {revision && (
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    if (
                      !rows.length ||
                      window.confirm("기존 편집 내용을 교체할까요?")
                    )
                      copy();
                  }}
                >
                  새 버전으로 복사
                </Button>
              )}
              {(edit || canApprove) && (
                <Button
                  disabled={busy || !!invalid.length || stale}
                  onClick={() => act(save)}
                >
                  {edit ? "초안 저장" : "승인 및 게시"}
                </Button>
              )}
            </div>
          </div>
          <p className="mt-3 text-sm text-slate-600">
            {visible.length}개 지표 ·{" "}
            {new Set(visible.map((r) => r.scenario)).size}개 시나리오 ·{" "}
            {new Set(visible.map((r) => r.job)).size}개 직무
          </p>
          {revision && !revision.publishedAt && (
            <p className="mt-2 text-sm">
              {stale
                ? "게시 기준이 변경되어 재작성해야 합니다."
                : canApprove
                  ? "전체 모델을 검토한 뒤 승인하세요."
                  : "작성자와 다른 조직 관리자가 승인합니다."}
            </p>
          )}
          {edit && (
            <fieldset disabled={busy} className="mt-5 space-y-3 border-t pt-4">
              {choices.length ? (
                <div className="flex gap-2">
                  <select
                    aria-label="평가 기준"
                    className={field}
                    value={index}
                    onChange={(e) => setIndex(Number(e.target.value))}
                  >
                    {choices.map((c, i) => (
                      <option key={i} value={i}>
                        {c.title} · {c.label} ({c.key})
                      </option>
                    ))}
                  </select>
                  <Button
                    disabled={rows.length >= 500}
                    onClick={() => setRows([...rows, sample(choices[index])])}
                  >
                    지표 추가
                  </Button>
                </div>
              ) : (
                <p>조직 소유 시나리오에 평가 기준을 먼저 연결하세요.</p>
              )}
              <details>
                <summary className="cursor-pointer text-sm font-medium text-teal-800">
                  엑셀 가져오기 · 양식 받기
                </summary>
                <p className="my-3 text-sm">
                  단일 시트 .xlsx 파일 또는 헤더 포함 붙여넣기를 지원합니다.
                  동일 시나리오는 한 직무·직급 조합에만 연결하세요. 복습유형은
                  원인 탐색, 관점 확인, 실행 합의, 없음 중 하나입니다.
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    variant="outline"
                    onClick={() => {
                      const url = URL.createObjectURL(
                        new Blob(
                          [
                            "\uFEFF" +
                              template(
                                rows.length
                                  ? rows
                                  : choices.slice(0, 500).map(sample),
                              ),
                          ],
                          { type: "text/tab-separated-values;charset=utf-8" },
                        ),
                      );
                      const a = document.createElement("a");
                      a.href = url;
                      a.download = "competency.tsv";
                      a.click();
                      setTimeout(() => URL.revokeObjectURL(url), 1000);
                    }}
                  >
                    엑셀용 양식 다운로드
                  </Button>
                  <input
                    type="file"
                    accept=".xlsx"
                    aria-label="엑셀 파일"
                    className="max-w-full text-sm"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (file)
                        void act(async () => {
                          if (file.size > 4194304)
                            throw Error("4MB 이하 파일을 사용하세요.");
                          replace(await readWorkbook(await file.arrayBuffer()));
                        });
                    }}
                  />
                </div>
                <textarea
                  aria-label="표 붙여넣기"
                  value={paste}
                  onChange={(e) => setPaste(e.target.value)}
                  placeholder={headers.join(" · ")}
                  className={field + " my-2"}
                />
                <Button
                  variant="outline"
                  onClick={() =>
                    act(async () =>
                      replace(
                        parseCells(
                          paste
                            .trimEnd()
                            .split(/\r?\n/)
                            .map((line) => line.split("\t")),
                        ),
                      ),
                    )
                  }
                >
                  표 적용
                </Button>
              </details>
            </fieldset>
          )}
          {note && (
            <p role="status" className="mt-3 rounded bg-teal-50 p-3 text-sm">
              {note}
            </p>
          )}
          {invalid.slice(0, 5).map((msg) => (
            <p key={msg} role="alert" className="mt-2 text-sm text-red-700">
              {msg}
            </p>
          ))}
        </div>
        {visible.map((r, i) => (
          <fieldset
            key={i}
            disabled={busy}
            className="rounded-xl border bg-white p-5"
          >
            <div className="mb-4 flex items-center justify-between">
              <strong>
                {i + 1}.{" "}
                {choices.find((c) => c.scenario === r.scenario)?.title ??
                  r.scenario}{" "}
                · {r.key}
              </strong>
              {edit && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setRows(rows.filter((_, j) => j !== i))}
                >
                  삭제
                </Button>
              )}
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {columns.map((key, j) => {
                if (key === "scenario" || key === "key") return null;
                const numeric = key === "target" || key === "weight";
                const update = (value: string) =>
                  setRows(
                    rows.map((v, k) =>
                      k === i
                        ? { ...v, [key]: numeric ? Number(value) : value }
                        : v,
                    ),
                  );
                return (
                  <label
                    key={key}
                    className={
                      "text-xs text-slate-600 " +
                      (key === "goal" || key === "example"
                        ? "sm:col-span-2"
                        : "")
                    }
                  >
                    {headers[j]}
                    {!edit ? (
                      <div className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-900">
                        {r[key]}
                      </div>
                    ) : key === "practice" ? (
                      <select
                        className={field}
                        value={r[key]}
                        onChange={(e) => update(e.target.value)}
                      >
                        {practiceTypes.map((v) => (
                          <option key={v}>{v}</option>
                        ))}
                      </select>
                    ) : key === "goal" || key === "example" ? (
                      <textarea
                        className={field}
                        value={r[key]}
                        onChange={(e) => update(e.target.value)}
                      />
                    ) : (
                      <input
                        className={field}
                        type={numeric ? "number" : "text"}
                        value={r[key]}
                        onChange={(e) => update(e.target.value)}
                      />
                    )}
                  </label>
                );
              })}
            </div>
          </fieldset>
        ))}
      </div>
    </div>
  );
}
