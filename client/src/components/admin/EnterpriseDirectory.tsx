import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { authFetchRaw } from "@/lib/authFetch";
type Person = {
  id: string;
  name: string;
  department: string | null;
  title: string | null;
  job: string | null;
};
export function EnterpriseDirectory({ userId }: { userId: string }) {
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState("");
  const [open, setOpen] = useState(false);
  const { data: enabled } = useQuery({
    queryKey: ["enterprise-enabled", userId],
    retry: false,
    queryFn: async () => {
      const res = await authFetchRaw("/api/enterprise/status");
      return res.ok && (await res.json()).enabled === true;
    },
  });
  const { data, isError, isFetching, refetch } = useQuery<{
    total: number;
    people: Person[];
  } | null>({
    queryKey: ["enterprise-directory", userId, page, filters, open],
    enabled: !!enabled && open,
    gcTime: 0,
    retry: false,
    queryFn: async () => {
      const res = await authFetchRaw(
        "/api/enterprise/directory?page=" + page + "&" + filters,
      );
      if ([403, 404].includes(res.status)) return null;
      if (!res.ok) throw Error();
      return res.json();
    },
  });
  if (isError)
    return <button onClick={() => refetch()}>기업 명단 다시 조회</button>;
  if (!enabled) return null;
  return (
    <section className="mb-4 space-y-3 rounded-xl border p-4 text-sm">
      <button
        aria-expanded={open}
        className="font-semibold"
        onClick={() => {
          setPage(1);
          setFilters("");
          setOpen(!open);
        }}
      >
        기업 교육 대상자 {open ? "접기" : "조회"}
      </button>
      {open && data === null ? (
        <p>조회 가능한 조직이 없습니다.</p>
      ) : (
        open && (
          <>
            <form
              className="flex flex-wrap gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const values = new FormData(e.currentTarget);
                const params = new URLSearchParams();
                for (const key of ["department", "title", "job"])
                  params.set(key, String(values.get(key) || "").trim());
                setPage(1);
                setFilters(params.toString());
              }}
            >
              {[
                ["department", "부서"],
                ["title", "직급"],
                ["job", "직무"],
              ].map(([key, label]) => (
                <input
                  className="rounded border bg-transparent p-2"
                  key={key}
                  name={key}
                  aria-label={label}
                  placeholder={label + " (정확히 일치)"}
                  maxLength={200}
                />
              ))}
              <button className="rounded bg-blue-700 px-4 py-2 text-white">
                검색
              </button>
            </form>
            {isFetching ? (
              <p>조회 중…</p>
            ) : (
              data && (
                <>
                  <p>
                    활성 계정 {data.total.toLocaleString()}명 · 전체 조직 기준
                  </p>
                  <div className="overflow-auto">
                    <table className="w-full text-left">
                      <thead>
                        <tr>
                          {["이름", "부서", "직급", "직무"].map((h) => (
                            <th key={h}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {data.people.map((p) => (
                          <tr key={p.id} className="border-t">
                            <td>{p.name}</td>
                            <td>{p.department || "—"}</td>
                            <td>{p.title || "—"}</td>
                            <td>{p.job || "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="flex gap-4">
                    <button
                      disabled={page <= 1}
                      onClick={() => setPage(page - 1)}
                    >
                      이전
                    </button>
                    {page}쪽
                    <button
                      disabled={page * 25 >= data.total}
                      onClick={() => setPage(page + 1)}
                    >
                      다음
                    </button>
                  </div>
                </>
              )
            )}
          </>
        )
      )}
    </section>
  );
}
