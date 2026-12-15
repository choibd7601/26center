// 엑셀에서 복사한 여러 줄(탭 구분)을 경비내역서 행으로 바꾼다. 화면 없이 쓰는 순수 함수.
//
// 알아보는 열 순서 (열 개수와 3번째 칸이 숫자인지로 구분)
//  A) 날짜 | 거래처 | 금액 | 담당자 | 결제수단 | 내역 | 금액(확인용) | 비고 | 계정과목   (장부 형식)
//  B) 일자 | 사용처 | 내용 | 총금액 | 비고 | 관리비부과항목                               (이 사이트 경비내역서 형식)

export type BulkRow = { date: string; vendor: string; desc: string; amount: string; note: string; category: string };

export type ParsedLine = {
  line: number; // 붙여넣은 글의 몇 번째 줄인지 (1부터)
  row: BulkRow;
  errors: string[]; // 저장하면 안 되는 문제
  warnings: string[]; // 저장은 되지만 확인이 필요한 점
  dupOf: number | null; // 같은 내용이 앞에 이미 있을 때 그 줄 번호
  dupExisting: boolean; // 지금 경비내역서에 같은 행이 이미 있을 때
};

export type ParseResult = { lines: ParsedLine[]; blank: number };

const pad = (n: number) => String(n).padStart(2, "0");

export function parseNum(s: string): number | null {
  const t = s.replace(/[\s,₩원]/g, "");
  if (!t) return null;
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  return Number(t);
}

const fmt = (n: number) => n.toLocaleString("ko-KR");

// 2026/11/20, 2026-11-21, 2026.11.5, 2026. 11. 5, 11/20(달을 아는 경우) → 2026-11-20
export function parseDate(s: string, ym?: string): string | null {
  const t = s.trim();
  let y: number, m: number, d: number;
  let r = t.match(/^(\d{4})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})\s*[.일]?$/);
  if (r) [y, m, d] = [+r[1], +r[2], +r[3]];
  else if ((r = t.match(/^(\d{1,2})\s*[-./월]\s*(\d{1,2})\s*[.일]?$/)) && ym) [y, m, d] = [+ym.slice(0, 4), +r[1], +r[2]];
  else return null;
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

const rowKey = (r: BulkRow) =>
  [r.date, r.vendor.replace(/\s/g, ""), parseNum(r.amount) ?? r.amount, r.desc.replace(/\s/g, "")].join("|");

export function parseBulk(text: string, opts: { ym?: string; existing?: BulkRow[]; categories?: string[] } = {}): ParseResult {
  const { ym, existing = [], categories } = opts;
  const lines: ParsedLine[] = [];
  let blank = 0;
  const seen = new Map<string, number>();
  const existingKeys = new Set(existing.filter((r) => r.amount || r.vendor || r.desc).map(rowKey));

  text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .forEach((raw, idx) => {
      const cells = raw.split("\t").map((c) => c.trim());
      if (cells.every((c) => !c)) {
        if (raw.length) blank++;
        return;
      }
      const errors: string[] = [];
      const warnings: string[] = [];
      const get = (i: number) => cells[i] ?? "";

      // 3번째 칸이 숫자면 장부 형식(A), 아니면 경비내역서 형식(B)
      const ledger = parseNum(get(2)) != null || cells.length >= 8;
      let dateS: string, vendor: string, desc: string, amountS: string, note: string, category: string;
      let checkAmount = "";
      if (ledger) {
        dateS = get(0);
        vendor = get(1);
        amountS = get(2);
        desc = get(5);
        checkAmount = get(6);
        note = [get(3), get(4), get(7)].filter(Boolean).join(" ");
        category = get(8);
      } else {
        [dateS, vendor, desc, amountS, note, category] = [get(0), get(1), get(2), get(3), get(4), get(5)];
      }

      const date = dateS ? parseDate(dateS, ym) : null;
      if (!dateS) errors.push("날짜 없음");
      else if (!date) errors.push(`날짜를 알 수 없음: ${dateS}`);

      const amount = parseNum(amountS);
      if (!amountS) errors.push("금액 없음");
      else if (amount == null) errors.push(`금액을 알 수 없음: ${amountS}`);
      else if (amount <= 0) warnings.push("금액이 0 이하");

      if (checkAmount) {
        const c = parseNum(checkAmount);
        if (c != null && amount != null && c !== amount) warnings.push(`금액 두 칸이 다름 (${fmt(amount)} / ${fmt(c)})`);
      }
      if (!vendor && !desc) warnings.push("거래처·내역 없음");
      if (!category) warnings.push("계정과목 없음");
      else if (categories && !categories.includes(category)) warnings.push(`부과항목 목록에 없음: ${category}`);
      // 날짜가 지난달이어도 열어 둔 달 경비내역서에 그대로 넣는다(경비내역서는 지난달 1일부터 받음).
      // 지난달·이번 달이 아닌 날짜만 알려준다.
      if (date && ym) {
        const [y, m] = ym.split("-").map(Number);
        const prev = m === 1 ? `${y - 1}-12` : `${y}-${pad(m - 1)}`;
        const dm = date.slice(0, 7);
        if (dm !== ym && dm !== prev) warnings.push(`${+ym.slice(5)}월·지난달이 아닌 날짜`);
      }

      const row: BulkRow = {
        date: date ?? dateS,
        vendor,
        desc,
        amount: amount == null ? amountS : fmt(amount),
        note,
        category,
      };
      const key = rowKey(row);
      const dupOf = seen.get(key) ?? null;
      if (dupOf == null) seen.set(key, idx + 1);
      lines.push({ line: idx + 1, row, errors, warnings, dupOf, dupExisting: existingKeys.has(key) });
    });
  return { lines, blank };
}
