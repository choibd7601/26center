// 미납 법적조치: 호실별 미납 사건 카드 하나에 전기차단 → 내용증명 → 지급명령 → 경매 기록을 쌓는다.
// 대장 4개는 이 카드들을 단계별로 모아 보여 주는 화면이다. 세대 명부(입주자·전입/전출·할인)는 따로 저장한다.

export type Stage = "cutoff" | "certified" | "order" | "auction" | "closed" | "hold";
export type LedgerKey = "cutoff" | "certified" | "order" | "auction";

export const STAGE_LABEL: Record<Stage, string> = {
  cutoff: "전기차단",
  certified: "내용증명",
  order: "지급명령",
  auction: "경매",
  closed: "종결",
  hold: "보류",
};
export const LEDGERS: LedgerKey[] = ["cutoff", "certified", "order", "auction"];
export const LEDGER_TITLE: Record<LedgerKey, string> = {
  cutoff: "전기차단 관리대장",
  certified: "내용증명 발송대장",
  order: "지급명령 관리대장",
  auction: "경매 관리대장",
};

export type FieldType = "text" | "date" | "money" | "select" | "note";
export type Field = { k: string; label: string; type: FieldType; options?: string[]; list?: boolean };

// list: 대장 화면 표에 보이는 칸 (엑셀·인쇄에는 모든 칸이 들어감)
export const FIELDS: Record<LedgerKey, Field[]> = {
  cutoff: [
    { k: "noticeDate", label: "단전안내문 고지일", type: "date", list: true },
    { k: "noticeMethod", label: "고지 방법", type: "select", options: ["현장 부착", "등기우편", "문자", "직접 전달", "기타"] },
    { k: "noticeProof", label: "고지 증빙(사진·도달)", type: "select", options: ["확인함", "미확인"] },
    { k: "plannedDate", label: "단전 예정일", type: "date" },
    { k: "cutDate", label: "차단일", type: "date", list: true },
    { k: "cutBy", label: "실행자", type: "text" },
    { k: "breaker", label: "차단기·계량기 번호", type: "text" },
    { k: "restoreDate", label: "재통전일", type: "date", list: true },
    { k: "restoreReason", label: "재통전 사유", type: "select", options: ["완납", "분납 약정", "기타"] },
    { k: "followUp", label: "사후조치", type: "select", options: ["재통전", "분납 약정", "내용증명으로 이관", "보류", "종결"], list: true },
    { k: "note", label: "비고", type: "note", list: true },
  ],
  certified: [
    { k: "round", label: "차수", type: "select", options: ["1차", "2차", "3차", "최종"], list: true },
    { k: "sentDate", label: "발송일", type: "date", list: true },
    { k: "regNo", label: "등기번호", type: "text", list: true },
    { k: "recipient", label: "수신인", type: "select", options: ["소유주", "입주자", "연대보증인", "기타"], list: true },
    { k: "recipientAddr", label: "수신 주소", type: "text" },
    { k: "claimAmount", label: "청구금액", type: "money", list: true },
    { k: "claimDate", label: "청구금액 기준일", type: "date" },
    { k: "dueDate", label: "납부 기한", type: "date", list: true },
    { k: "deliveredDate", label: "도달일", type: "date", list: true },
    { k: "returned", label: "도달 여부", type: "select", options: ["정상 도달", "반송"] },
    { k: "returnReason", label: "반송 사유", type: "text" },
    { k: "result", label: "결과", type: "select", options: ["납부", "일부 납부", "무응답", "이의 제기"], list: true },
    { k: "followUp", label: "사후조치", type: "select", options: ["재발송", "지급명령으로 이관", "종결"], list: true },
    { k: "note", label: "비고", type: "note" },
  ],
  order: [
    { k: "caseNo", label: "사건번호", type: "text", list: true },
    { k: "court", label: "관할법원", type: "text", list: true },
    { k: "debtor", label: "채무자", type: "text" },
    { k: "debtorAddr", label: "채무자 주소", type: "text" },
    { k: "principal", label: "청구 원금", type: "money", list: true },
    { k: "interest", label: "지연손해금", type: "money" },
    { k: "procCost", label: "독촉절차비용", type: "money" },
    { k: "period", label: "청구 대상 기간", type: "text" },
    { k: "filedDate", label: "신청일", type: "date", list: true },
    { k: "lawyer", label: "담당 변호사", type: "text", list: true },
    { k: "servedDate", label: "정본 송달일", type: "date", list: true },
    { k: "objection", label: "이의신청", type: "select", options: ["없음", "있음"], list: true },
    { k: "objectionDate", label: "이의신청일", type: "date" },
    { k: "finalDate", label: "확정일", type: "date", list: true },
    { k: "suitNo", label: "소송 전환 사건번호·기일", type: "text" },
    { k: "fees", label: "비용(인지대·송달료·수임료)", type: "money" },
    { k: "result", label: "결과", type: "select", options: ["확정", "소송 진행", "화해·조정", "취하"], list: true },
    { k: "followUp", label: "사후조치", type: "select", options: ["경매로 이관", "종결"] },
    { k: "note", label: "비고", type: "note" },
  ],
  auction: [
    { k: "kind", label: "구분", type: "select", options: ["직접 신청(강제경매)", "배당요구"], list: true },
    { k: "caseNo", label: "사건번호", type: "text", list: true },
    { k: "court", label: "법원", type: "text", list: true },
    { k: "title", label: "집행권원", type: "text" },
    { k: "filedDate", label: "신청일", type: "date", list: true },
    { k: "startDate", label: "개시결정일", type: "date" },
    { k: "claimDeadline", label: "배당요구 종기일", type: "date", list: true },
    { k: "appraisal", label: "감정가", type: "money" },
    { k: "saleDates", label: "매각기일(회차·최저가·결과)", type: "note" },
    { k: "saleDate", label: "매각허가일", type: "date" },
    { k: "payDate", label: "대금납부일", type: "date" },
    { k: "distDate", label: "배당기일", type: "date", list: true },
    { k: "distAmount", label: "배당액(회수액)", type: "money", list: true },
    { k: "cost", label: "비용(예납금 등)", type: "money" },
    { k: "followUp", label: "사후조치", type: "select", options: ["새 소유자에게 청구", "종결"] },
    { k: "note", label: "비고", type: "note" },
  ],
};

export type Row = Record<string, string>;
export type HistoryEntry = { at: string; who: string; text: string };
// 첨부파일: 파일 자체는 Vercel Blob(비공개)에, 사건에는 목록만 저장
export type Attachment = { id: string; name: string; path: string; size: number; type: string; stage: string; at: string; who: string; shared: boolean };

export type Case = {
  id: string;
  unit: string;
  owner: string;
  ownerPhone: string;
  tenant: string;
  tenantPhone: string;
  address: string; // 송달 주소
  amount: string; // 현재 미납금
  amountDate: string; // 기준일
  months: string; // 미납 개월
  firstUnpaid: string; // 가장 오래된 미납월 YYYY-MM (소멸시효 알림용)
  stage: Stage;
  cutoff: Row | null;
  certified: Row[];
  order: Row | null;
  auction: Row | null;
  lawyerNote: string; // 변호사 의견·진행 메모
  memo: string;
  history: HistoryEntry[];
  attachments: Attachment[];
  deleted: boolean;
  createdAt: string;
};

export function makeId() {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}
export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export const emptyRow = (k: LedgerKey): Row => Object.fromEntries(FIELDS[k].map((f) => [f.k, ""]));

export function newCase(id = makeId()): Case {
  return {
    id,
    unit: "",
    owner: "",
    ownerPhone: "",
    tenant: "",
    tenantPhone: "",
    address: "",
    amount: "",
    amountDate: today(),
    months: "",
    firstUnpaid: "",
    stage: "cutoff",
    cutoff: emptyRow("cutoff"),
    certified: [],
    order: null,
    auction: null,
    lawyerNote: "",
    memo: "",
    history: [],
    attachments: [],
    deleted: false,
    createdAt: new Date().toISOString(),
  };
}

const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
const fixRow = (k: LedgerKey, r: unknown): Row => {
  const o = (r && typeof r === "object" ? r : {}) as Record<string, unknown>;
  return Object.fromEntries(FIELDS[k].map((f) => [f.k, str(o[f.k])]));
};

export function normalizeCase(v: unknown, id: string): Case | null {
  if (!v || typeof v !== "object") return null;
  const c = v as Partial<Case>;
  const base = newCase(id);
  return {
    ...base,
    ...c,
    id,
    stage: (c.stage && c.stage in STAGE_LABEL ? c.stage : "cutoff") as Stage,
    cutoff: c.cutoff ? fixRow("cutoff", c.cutoff) : null,
    certified: Array.isArray(c.certified) ? c.certified.map((r) => fixRow("certified", r)) : [],
    order: c.order ? fixRow("order", c.order) : null,
    auction: c.auction ? fixRow("auction", c.auction) : null,
    history: Array.isArray(c.history) ? c.history : [],
    attachments: Array.isArray(c.attachments) ? c.attachments : [],
    deleted: !!c.deleted,
  };
}

/** 이 사건이 해당 대장에 줄이 있는지 */
export function inLedger(c: Case, k: LedgerKey) {
  return k === "certified" ? c.certified.length > 0 : !!c[k];
}

export function num(s: string) {
  const n = Number(String(s).replace(/[^\d.-]/g, ""));
  return Number.isFinite(n) ? n : 0;
}
export const won = (n: number) => (n ? n.toLocaleString("ko-KR") : "");
export const money = (s: string) => (s.trim() ? num(s).toLocaleString("ko-KR") : "");

/** 미회수 잔액 = 미납금 − 배당액 */
export function remaining(c: Case) {
  return num(c.amount) - num(c.auction?.distAmount ?? "");
}

/** 연락처 가리기: 010-1234-5678 → 010-****-5678 */
export function maskPhone(p: string) {
  const d = p.replace(/\D/g, "");
  if (d.length < 8) return p ? "****" : "";
  return `${d.slice(0, 3)}-****-${d.slice(-4)}`;
}

function addDays(d: string, n: number) {
  const t = new Date(d + "T00:00:00");
  t.setDate(t.getDate() + n);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
}
function daysBetween(a: string, b: string) {
  return Math.round((Date.parse(b + "T00:00:00") - Date.parse(a + "T00:00:00")) / 864e5);
}

export type Alert = { caseId: string; unit: string; date: string; text: string; level: "due" | "soon" };

/** 현황판에 띄울 기한 알림 */
export function alertsOf(c: Case, now = today()): Alert[] {
  const out: Alert[] = [];
  const push = (date: string, text: string, windowDays: number) => {
    if (!date) return;
    const d = daysBetween(now, date);
    if (d > windowDays) return;
    out.push({ caseId: c.id, unit: c.unit, date, text, level: d <= 0 ? "due" : "soon" });
  };
  if (c.deleted || c.stage === "closed") return out;
  const co = c.cutoff;
  if (co && c.stage === "cutoff" && co.plannedDate && !co.cutDate && !co.restoreDate) push(co.plannedDate, "단전 예정일", 7);
  for (const r of c.certified) if (r.dueDate && !r.result) push(r.dueDate, `내용증명(${r.round || "차수 미기재"}) 납부 기한`, 7);
  const o = c.order;
  if (o && o.servedDate && !o.finalDate && o.objection !== "있음") push(addDays(o.servedDate, 14), "지급명령 이의신청 기간 끝(송달 후 2주, 확정 여부 확인)", 14);
  const a = c.auction;
  if (a && a.claimDeadline) push(a.claimDeadline, "경매 배당요구 종기", 30);
  if (c.firstUnpaid && /^\d{4}-\d{2}$/.test(c.firstUnpaid)) {
    const [y, m] = c.firstUnpaid.split("-").map(Number);
    const limit = `${y + 3}-${String(m).padStart(2, "0")}-01`;
    if (!o?.filedDate) push(limit, "가장 오래된 미납분 3년 경과(소멸시효 확인, 변호사 상담)", 180);
  }
  return out;
}

/* ---------- 엑셀·인쇄용 표 ---------- */

export type CommonOpt = { mask: boolean };
export const COMMON_HEAD = ["호실", "소유주", "입주자", "연락처", "미납금", "기준일", "진행 단계"];
export function commonCells(c: Case, o: CommonOpt) {
  const ph = (p: string) => (o.mask ? maskPhone(p) : p);
  const phones = [c.ownerPhone && `소유 ${ph(c.ownerPhone)}`, c.tenantPhone && `입주 ${ph(c.tenantPhone)}`].filter(Boolean).join(" / ");
  return [c.unit, c.owner, c.tenant, phones, money(c.amount), c.amountDate, STAGE_LABEL[c.stage]];
}
function cell(f: Field, r: Row | null | undefined) {
  const v = r?.[f.k] ?? "";
  return f.type === "money" ? money(v) : v;
}

/** 대장 하나를 표(머리줄 + 줄들)로 */
export function ledgerGrid(cases: Case[], k: LedgerKey, o: CommonOpt): string[][] {
  const head = [...COMMON_HEAD, ...FIELDS[k].map((f) => f.label)];
  if (k === "auction") head.push("미회수 잔액");
  const rows: string[][] = [];
  for (const c of cases) {
    if (!inLedger(c, k)) continue;
    const rs = k === "certified" ? c.certified : [c[k] as Row];
    for (const r of rs) {
      const line = [...commonCells(c, o), ...FIELDS[k].map((f) => cell(f, r))];
      if (k === "auction") line.push(won(remaining(c)));
      rows.push(line);
    }
  }
  return [head, ...rows];
}

export const byUnit = (a: { unit: string }, b: { unit: string }) => a.unit.localeCompare(b.unit, "ko", { numeric: true });

/* ---------- 세대 명부 ---------- */

export type Resident = {
  id: string;
  unit: string;
  name: string;
  phone: string;
  moveIn: string;
  moveOut: string;
  discount: string; // 할인 종류 (빈칸 = 없음)
  discountFrom: string; // YYYY-MM
  discountTo: string; // YYYY-MM
  checkedAt: string; // 증빙 확인일
  nextCheck: string; // 다음 확인일
  discountAmount: string; // 월 할인액
  note: string;
};
export type OwnerEntry = {
  id: string;
  unit: string;
  name: string; // 소유주(공유 시 대표자)
  phone: string;
  address: string; // 송달 주소
  coOwners: string; // 다른 공유자
  area: string; // 전유면적(㎡)
  note: string;
};
export type Roster = { owners: OwnerEntry[]; residents: Resident[]; discountTypes: string[] };

export const emptyOwner = (unit = ""): OwnerEntry => ({ id: makeId(), unit, name: "", phone: "", address: "", coOwners: "", area: "", note: "" });
/** 호실 표기 맞추기: " 1107호 " → "1107" */
export const normUnit = (u: string) => u.trim().replace(/\s+/g, "").replace(/호$/, "");

export const DEFAULT_DISCOUNTS = ["기초주거할인", "기초수급할인", "장애할인"];

export const emptyResident = (unit = "", discount = ""): Resident => ({
  id: makeId(),
  unit,
  name: "",
  phone: "",
  moveIn: "",
  moveOut: "",
  discount,
  discountFrom: "",
  discountTo: "",
  checkedAt: "",
  nextCheck: "",
  discountAmount: "",
  note: "",
});

/** 처음 열 때 받은 할인 세대를 넣어 둔다 */
export function seedRoster(): Roster {
  const seed: [string, string][] = [
    ["1107", "기초주거할인"],
    ["1222", "기초수급할인"],
    ["1228", "기초수급할인"],
    ["1416", "기초수급할인"],
    ["1511", "장애할인"],
  ];
  return { owners: [], residents: seed.map(([u, d]) => emptyResident(u, d)), discountTypes: [...DEFAULT_DISCOUNTS] };
}

export function normalizeRoster(v: unknown): Roster | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Partial<Roster>;
  return {
    owners: Array.isArray(r.owners) ? r.owners.map((x) => ({ ...emptyOwner(), ...x })) : [],
    residents: Array.isArray(r.residents) ? r.residents.map((x) => ({ ...emptyResident(), ...x })) : [],
    discountTypes: Array.isArray(r.discountTypes) && r.discountTypes.length ? r.discountTypes : [...DEFAULT_DISCOUNTS],
  };
}

/** 지금 사는 세대 (전출일이 없거나 오늘 이후) */
export const isCurrent = (r: Resident, now = today()) => !r.moveOut || r.moveOut > now;

export type RosterAlert = { id: string; unit: string; text: string };
export function rosterAlerts(roster: Roster, now = today()): RosterAlert[] {
  const out: RosterAlert[] = [];
  for (const r of roster.residents) {
    if (!r.discount) continue;
    if (r.moveOut && (!r.discountTo || r.discountTo > r.moveOut.slice(0, 7)))
      out.push({ id: r.id, unit: r.unit, text: `전출(${r.moveOut}) 했는데 ${r.discount} 종료월이 ${r.discountTo || "비어 있음"}` });
    if (isCurrent(r, now) && r.nextCheck && daysBetween(now, r.nextCheck) <= 30)
      out.push({ id: r.id, unit: r.unit, text: `${r.discount} 증빙 재확인일 ${r.nextCheck}` });
  }
  return out;
}

/** 엑셀 붙여넣기: 호실 | 이름 | 연락처 | 전입일 | 전출일 | 할인 종류 */
export function parseRosterPaste(text: string): Resident[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.split("\t").map((s) => s.trim()))
    .filter((c) => c.some(Boolean))
    .filter((c) => !/호실|호수/.test(c[0] ?? ""))
    .map((c) => ({
      ...emptyResident(c[0]?.replace(/호$/, "") ?? "", c[5] ?? ""),
      name: c[1] ?? "",
      phone: c[2] ?? "",
      moveIn: normDate(c[3] ?? ""),
      moveOut: normDate(c[4] ?? ""),
    }));
}
function normDate(s: string) {
  const m = s.match(/^(\d{4})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})/);
  return m ? `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}` : s;
}

export const fmtSize = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);
