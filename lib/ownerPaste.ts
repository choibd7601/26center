// 엑셀에서 복사한 소유주 명부(탭 구분)를 읽는다. 화면 없이 쓰는 순수 함수.
//
// 첫 줄에 제목(호실, 소유주, 연락처 …)이 있으면 제목으로 열을 찾고,
// 없으면 기본 순서: 호실 | 소유주 | 연락처 | 주소 | 입주자 | 입주자 연락처 | 비고
import { normUnit, type OwnerEntry, type Resident } from "@/lib/collection";

export type OwnerField = "unit" | "name" | "phone" | "address" | "coOwners" | "area" | "tenant" | "tenantPhone" | "note";
export const OWNER_FIELD_LABEL: Record<OwnerField, string> = {
  unit: "호실",
  name: "소유주",
  phone: "연락처",
  address: "주소",
  coOwners: "공유자",
  area: "전유면적",
  tenant: "입주자",
  tenantPhone: "입주자 연락처",
  note: "비고",
};
const DEFAULT_ORDER: OwnerField[] = ["unit", "name", "phone", "address", "tenant", "tenantPhone", "note"];

// 제목 글자 → 칸 (먼저 맞는 것)
const HEADER: [RegExp, OwnerField][] = [
  [/^(호실|호수|호|동호수|세대)$/, "unit"],
  [/(입주자|임차인|사용자).*(연락|전화|휴대|핸드폰|번호)/, "tenantPhone"],
  [/(입주자|임차인|사용자|세입자)/, "tenant"],
  [/(연락|전화|휴대|핸드폰|번호)/, "phone"],
  [/(공유자)/, "coOwners"],
  [/(면적|㎡|m2)/i, "area"],
  [/(주소|송달)/, "address"],
  [/(소유|성명|이름|구분소유자|대표)/, "name"],
  [/(비고|메모)/, "note"],
];

export type OwnerRow = Record<OwnerField, string>;
export type OwnerLine = {
  line: number;
  row: OwnerRow;
  errors: string[];
  warnings: string[];
  exists: boolean; // 명부에 같은 호실이 이미 있음 → 갱신
  dupOf: number | null; // 붙여넣은 글 안에서 같은 호실이 앞에 있음
};
export type OwnerParse = { lines: OwnerLine[]; blank: number; header: OwnerField[] | null };

function headerOf(cells: string[]): OwnerField[] | null {
  const fields = cells.map((c) => HEADER.find(([re]) => re.test(c.replace(/\s/g, "")))?.[1] ?? null);
  if (!fields.includes("unit") || fields.filter(Boolean).length < 2) return null;
  return fields.map((f) => f ?? ("note" as OwnerField));
}

const PHONE_RE = /^0\d{1,2}-?\d{3,4}-?\d{4}$/;
export function fmtPhone(p: string) {
  const d = p.replace(/\D/g, "");
  if (d.length === 11) return `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`;
  if (d.length === 10) return d.startsWith("02") ? `02-${d.slice(2, 6)}-${d.slice(6)}` : `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
  if (d.length === 9 && d.startsWith("02")) return `02-${d.slice(2, 5)}-${d.slice(5)}`;
  return p.trim();
}

export function parseOwners(text: string, existingUnits: string[]): OwnerParse {
  const raw = text.split(/\r?\n/);
  const have = new Set(existingUnits.map(normUnit));
  let header: OwnerField[] | null = null;
  let blank = 0;
  const lines: OwnerLine[] = [];
  const seen = new Map<string, number>();
  raw.forEach((l, i) => {
    const cells = l.split("\t").map((c) => c.trim());
    if (!cells.some(Boolean)) {
      if (i < raw.length - 1 || l.trim()) blank += 1;
      return;
    }
    if (!lines.length && !header) {
      const h = headerOf(cells);
      if (h) {
        header = h;
        return;
      }
    }
    const order = header ?? DEFAULT_ORDER;
    const row = Object.fromEntries(Object.keys(OWNER_FIELD_LABEL).map((k) => [k, ""])) as OwnerRow;
    cells.forEach((c, j) => {
      const f = order[j];
      if (!f || !c) return;
      row[f] = row[f] ? `${row[f]} ${c}` : c;
    });
    row.unit = normUnit(row.unit);
    if (row.phone) row.phone = fmtPhone(row.phone);
    if (row.tenantPhone) row.tenantPhone = fmtPhone(row.tenantPhone);
    const errors: string[] = [];
    const warnings: string[] = [];
    if (!row.unit) errors.push("호실이 없습니다");
    if (!row.name && !row.tenant) warnings.push("소유주·입주자 이름이 없습니다");
    if (row.phone && !PHONE_RE.test(row.phone)) warnings.push("연락처 형식 확인");
    if (row.tenantPhone && !PHONE_RE.test(row.tenantPhone)) warnings.push("입주자 연락처 형식 확인");
    const dupOf = row.unit && seen.has(row.unit) ? seen.get(row.unit)! : null;
    if (row.unit && dupOf == null) seen.set(row.unit, i + 1);
    lines.push({ line: i + 1, row, errors, warnings, exists: have.has(row.unit), dupOf });
  });
  return { lines, blank, header };
}

/** 소유주 명부에 반영: 같은 호실은 갱신(빈칸은 기존 값 유지), 없으면 추가. 입주자는 세대 명부에 넣는다. */
export function applyOwners(owners: OwnerEntry[], residents: Resident[], rows: OwnerRow[], make: { owner: (u: string) => OwnerEntry; resident: (u: string) => Resident }) {
  const os = owners.map((o) => ({ ...o }));
  const rs = residents.map((r) => ({ ...r }));
  let added = 0;
  let updated = 0;
  let tenants = 0;
  for (const r of rows) {
    let o = os.find((x) => normUnit(x.unit) === r.unit);
    if (!o) {
      o = make.owner(r.unit);
      os.push(o);
      added += 1;
    } else updated += 1;
    for (const k of ["name", "phone", "address", "coOwners", "area", "note"] as const) if (r[k]) o[k] = r[k];
    if (r.tenant) {
      const cur = rs.filter((x) => normUnit(x.unit) === r.unit && !x.moveOut);
      const same = cur.find((x) => x.name === r.tenant) ?? cur.find((x) => !x.name);
      if (same) {
        same.name = r.tenant;
        if (r.tenantPhone) same.phone = r.tenantPhone;
      } else {
        const n = make.resident(r.unit);
        n.name = r.tenant;
        n.phone = r.tenantPhone;
        rs.push(n);
      }
      tenants += 1;
    }
  }
  return { owners: os, residents: rs, added, updated, tenants };
}
