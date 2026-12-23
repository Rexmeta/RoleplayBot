import {
  columns,
  headers,
  competencyRow,
  type CompetencyRow,
} from "@shared/competency";
const invalid = () =>
  new Error(
    "양식에 맞는 단일 시트 .xlsx 파일을 선택하세요. 수식과 암호는 지원하지 않습니다.",
  );
const max = 4 * 1024 * 1024;
export function parseCells(matrix: string[][]): CompetencyRow[] {
  const [first, ...body] = matrix;
  if (!first || first.join("\t") !== headers.join("\t") || body.length > 500)
    throw invalid();
  const rows = body
    .filter((row) => row.some((v) => v?.trim()))
    .map((row, i) => {
      if (row.length !== columns.length)
        throw Error(`${i + 2}행 열 개수가 맞지 않습니다.`);
      const obj = Object.fromEntries(
        columns.map((key, j) => [
          key,
          ["target", "weight"].includes(key) ? Number(row[j]) : row[j],
        ]),
      );
      const result = competencyRow.safeParse(obj);
      if (!result.success)
        throw Error(
          `${i + 2}행 · ${result.error.issues[0].path.join(".")} 항목을 확인하세요.`,
        );
      return result.data;
    });
  if (!rows.length) throw invalid();
  return rows;
}

// Read only worksheet XML and the optional shared string table. No external links.
export async function readWorkbook(bytes: ArrayBuffer) {
  if (bytes.byteLength > max || bytes.byteLength < 22) throw invalid();
  const view = new DataView(bytes);
  const u16 = (i: number) => view.getUint16(i, true);
  const u32 = (i: number) => view.getUint32(i, true);
  const decode = (data: ArrayBuffer) =>
    new TextDecoder("utf-8", { fatal: true }).decode(data);
  const end = bytes.byteLength - 22;
  if (u32(end) !== 0x06054b50 || u16(end + 10) > 128) throw invalid();
  let offset = u32(end + 16);
  const docs = new Map<string, Document>();
  for (let i = 0; i < u16(end + 10); i++) {
    if (u32(offset) !== 0x02014b50) throw invalid();
    const path = decode(
      bytes.slice(offset + 46, offset + 46 + u16(offset + 28)),
    );
    const method = u16(offset + 10),
      size = u32(offset + 20),
      length = u32(offset + 24),
      local = u32(offset + 42);
    offset += 46 + u16(offset + 28) + u16(offset + 30) + u16(offset + 32);
    if (
      /^xl\/worksheets\/[^/]+\.xml$/.test(path) &&
      path !== "xl/worksheets/sheet1.xml"
    )
      throw invalid();
    if (!["xl/worksheets/sheet1.xml", "xl/sharedStrings.xml"].includes(path))
      continue;
    if (
      docs.has(path) ||
      length > max ||
      u32(local) !== 0x04034b50 ||
      ![0, 8].includes(method)
    )
      throw invalid();
    const pos = local + 30 + u16(local + 26) + u16(local + 28);
    if (pos + size > end) throw invalid();
    const compressed = bytes.slice(pos, pos + size);
    let xml = compressed;
    if (method === 8) {
      const reader = new Blob([compressed])
        .stream()
        .pipeThrough(new DecompressionStream("deflate-raw"))
        .getReader();
      const out = new Uint8Array(length);
      let used = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (used + value.length > length) {
          await reader.cancel();
          throw invalid();
        }
        out.set(value, used);
        used += value.length;
      }
      if (used !== length) throw invalid();
      xml = out.buffer;
    }
    if (xml.byteLength !== length) throw invalid();
    const source = decode(xml);
    if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw invalid();
    const doc = new DOMParser().parseFromString(source, "application/xml");
    if (doc.getElementsByTagName("parsererror").length) throw invalid();
    docs.set(path, doc);
  }
  const strings = Array.from(
    docs.get("xl/sharedStrings.xml")?.getElementsByTagNameNS("*", "si") ?? [],
    (s) => s.textContent ?? "",
  );
  const sheet = docs.get("xl/worksheets/sheet1.xml");
  if (!sheet || sheet.getElementsByTagNameNS("*", "f").length) throw invalid();
  const rows = Array.from(sheet.getElementsByTagNameNS("*", "row"));
  if (rows.length > 501) throw invalid();
  return parseCells(
    rows.map((row) => {
      const cells: string[] = [];
      for (const c of Array.from(row.getElementsByTagNameNS("*", "c"))) {
        const ref = c.getAttribute("r") ?? "";
        if (!/^[A-K][0-9]+$/.test(ref)) throw invalid();
        const type = c.getAttribute("t");
        const raw = c.getElementsByTagNameNS("*", "v")[0]?.textContent ?? "";
        const i = ref.charCodeAt(0) - 65;
        if (cells[i] !== undefined || type === "e") throw invalid();
        cells[i] =
          type === "s"
            ? (strings[Number(raw)] ?? "")
            : type === "inlineStr"
              ? (c.textContent ?? "")
              : raw;
      }
      return cells;
    }),
  );
}
export function template(rows: CompetencyRow[]) {
  const safe = (v: unknown) =>
    String(v)
      .replace(/[\t\r\n]/g, " ")
      .replace(/^([=+@-])/, "'$1");
  return [
    headers.join("\t"),
    ...rows.map((r) => columns.map((c) => safe(r[c])).join("\t")),
  ].join("\r\n");
}
