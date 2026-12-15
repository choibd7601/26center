// 전기차단 현황표(호실 × 1~12월, 차단한 달에 O 표시) 엑셀을 읽는다. 화면 없이 쓰는 순수 함수.
import { normUnit } from "@/lib/collection";

export type CutoffItem = { unit: string; months: number[] };
export type CutoffParse = { year: number; items: CutoffItem[]; unitsRead: number };

const MARK = /^(o|ㅇ|○|●|v|✓|✔|x|차단|1)$/i;

export function parseCutoffSheet(sheetName: string, rows: string[][], fallbackYear: number): CutoffParse {
  const yearHit = [sheetName, ...rows.slice(0, 3).flat()].join(" ").match(/(20\d{2})\s*년/);
  const year = yearHit ? Number(yearHit[1]) : fallbackYear;
  // 월 제목 줄: "01월" "1월" 같은 칸이 여러 개 있는 줄
  let monthCol: Map<number, number> | null = null;
  let start = 0;
  for (let i = 0; i < Math.min(rows.length, 10); i++) {
    const m = new Map<number, number>();
    rows[i].forEach((c, j) => {
      const h = c.replace(/\s/g, "").match(/^0?(\d{1,2})월$/);
      if (h && Number(h[1]) >= 1 && Number(h[1]) <= 12) m.set(j, Number(h[1]));
    });
    if (m.size >= 3) {
      monthCol = m;
      start = i + 1;
      break;
    }
  }
  if (!monthCol) return { year, items: [], unitsRead: 0 };
  const items: CutoffItem[] = [];
  let unitsRead = 0;
  for (const r of rows.slice(start)) {
    const unit = normUnit((r.find((c) => /^[A-Za-z]?\d{2,4}\s*호?$/.test(c.trim())) ?? "").trim());
    if (!unit) continue;
    unitsRead += 1;
    const months = [...monthCol.entries()].filter(([j]) => MARK.test((r[j] ?? "").trim())).map(([, m]) => m);
    if (months.length) {
      const prev = items.find((x) => x.unit === unit);
      if (prev) prev.months = [...new Set([...prev.months, ...months])].sort((a, b) => a - b);
      else items.push({ unit, months: months.sort((a, b) => a - b) });
    }
  }
  return { year, items, unitsRead };
}

export const monthsText = (year: number, ms: number[]) => `${year}년 ${ms.map((m) => `${m}월`).join("·")}`;
