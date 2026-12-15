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

// 제목 글자 → 칸 (먼저 맞는 것). null 이면 그 열은 읽지 않는다(주민등록번호·순번 등).
const HEADER: [RegExp, OwnerField | null][] = [
  [/(주민|생년월일|등록번호|사업자|순번|^번호$|^no\.?$|등록일|부과)(?!.*면적)/i, null],
  [/^(호실|호수|호|동호수|세대)$/, "unit"],
  [/(입주자|임차인|사용자).*(연락|전화|휴대|핸드폰|번호)/, "tenantPhone"],
  [/(입주자|임차인|사용자|세입자)/, "tenant"],
  [/(연락|전화|휴대|핸드폰|번호)/, "phone"],
  [/(공유자)/, "coOwners"],
  [/(면적|㎡|m2)/i, "area"],
  [/(주소|송달)/, "address"],
  [/(소유|성명|이름|구분소유자|대표|상호)/, "name"],
  [/(비고|메모|특이)/, "note"],
];

// 이름 칸에 숫자만 있으면(순번 등) 이름으로 보지 않는다
const NAME_FIELDS: OwnerField[] = ["name", "tenant", "coOwners"];

export type OwnerRow = Record<OwnerField, string>;
export type OwnerLine = {
  line: number;
  row: OwnerRow;
  errors: string[];
  warnings: string[];
  exists: boolean; // 명부에 같은 호실이 이미 있음 → 갱신
  dupOf: number | null; // 붙여넣은 글 안에서 같은 호실이 앞에 있음
};
export type OwnerParse = { lines: OwnerLine[]; blank: number; header: (OwnerField | null)[] | null };

function headerOf(cells: string[]): (OwnerField | null)[] | null {
  const fields = cells.map((c) => {
    const t = c.replace(/\s/g, "");
    if (!t) return null;
    const hit = HEADER.find(([re]) => re.test(t));
    return hit ? hit[1] : null; // 모르는 제목의 열은 읽지 않음
  });
  if (!fields.includes("unit") || fields.filter(Boolean).length < 2) return null;
  return fields;
}

const DITTO = /^("|“|”|〃|''|상동|위와\s*같음|동일)$/;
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
  let header: (OwnerField | null)[] | null = null;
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
    const order: (OwnerField | null)[] = header ?? DEFAULT_ORDER;
    const row = Object.fromEntries(Object.keys(OWNER_FIELD_LABEL).map((k) => [k, ""])) as OwnerRow;
    cells.forEach((c, j) => {
      const f = order[j];
      if (!f || !c) return;
      if (NAME_FIELDS.includes(f) && /^[\d.,\s]+$/.test(c)) return;
      if (f === "area" && /^\d+(\.\d+)?$/.test(c)) c = String(Math.round(Number(c) * 1000) / 1000);
      row[f] = row[f] ? `${row[f]} ${c}` : c;
    });
    row.unit = normUnit(row.unit);
    // '"'·상동(위와 같음): 바로 위 줄이 같은 사람이면 그 값을 쓰고, 아니면 비워 둔다
    const prev = lines.at(-1)?.row;
    for (const k of ["phone", "address", "tenantPhone"] as const) {
      if (!DITTO.test(row[k])) continue;
      row[k] = prev && prev.name && prev.name === row.name ? prev[k] : "";
    }
    // 연락처 칸에 번호가 아닌 글(이름, 메모 등)이 있으면 비고로 옮긴다
    for (const k of ["phone", "tenantPhone"] as const) {
      if (row[k] && row[k].replace(/\D/g, "").length < 9) {
        row.note = [row.note, `${OWNER_FIELD_LABEL[k]}: ${row[k]}`].filter(Boolean).join(" / ");
        row[k] = "";
      }
    }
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
