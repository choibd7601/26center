"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "./collection.css";
import { loadData, loadList, queueSave, type SyncStatus } from "@/lib/store";
import SyncBadge from "@/components/SyncBadge";
import type { Meeting } from "@/lib/meeting";
import CaseSummary from "@/components/collection/CaseSummary";
import { OWNER_FIELD_LABEL, applyOwners, fmtPhone, parseOwners, type OwnerLine } from "@/lib/ownerPaste";
import {
  createShare,
  deleteAttachment,
  downloadAttachment,
  fetchShares,
  patchShare,
  shareUrl,
  uploadAttachment,
  type ShareInfo,
} from "@/lib/shareClient";
import {
  FIELDS,
  LEDGERS,
  LEDGER_TITLE,
  STAGE_LABEL,
  alertsOf,
  byUnit,
  emptyResident,
  emptyRow,
  fmtSize,
  inLedger,
  isCurrent,
  ledgerGrid,
  makeId,
  maskPhone,
  money,
  newCase,
  normalizeCase,
  normalizeRoster,
  normUnit,
  emptyOwner,
  num,
  parseRosterPaste,
  remaining,
  rosterAlerts,
  seedRoster,
  today,
  won,
  type Attachment,
  type Case,
  type Field,
  type LedgerKey,
  type OwnerEntry,
  type Resident,
  type Roster,
  type Row,
  type Stage,
} from "@/lib/collection";

const keyOf = (id: string) => `cases:${id}`;
type View = "dash" | LedgerKey | "all" | "share" | "owners" | "roster";
const VIEW_LABEL: Record<View, string> = {
  dash: "현황판",
  cutoff: "전기차단",
  certified: "내용증명",
  order: "지급명령",
  auction: "경매",
  all: "전체 사건",
  share: "변호사 공유",
  owners: "소유주 명부",
  roster: "세대 명부·할인",
};

// 처리 이력에 남길 작성자 이름 (이 브라우저에 기억)
const WHO_KEY = "26center:who";
function getWho() {
  try {
    return localStorage.getItem(WHO_KEY) ?? "";
  } catch {
    return "";
  }
}
function setWhoLS(v: string) {
  try {
    localStorage.setItem(WHO_KEY, v);
  } catch {}
}

function setUrl(id: string | null) {
  try {
    const u = new URL(window.location.href);
    if (id) u.searchParams.set("id", id);
    else u.searchParams.delete("id");
    window.history.replaceState(null, "", u.toString());
  } catch {}
}

async function saveXlsx(name: string, sheets: { name: string; grid: string[][] }[]) {
  const XLSX = await import("xlsx");
  const wb = XLSX.utils.book_new();
  for (const s of sheets) {
    const ws = XLSX.utils.aoa_to_sheet(s.grid);
    ws["!cols"] = (s.grid[0] ?? []).map((h) => ({ wch: Math.max(8, Math.min(30, h.length * 2 + 2)) }));
    XLSX.utils.book_append_sheet(wb, ws, s.name.slice(0, 31));
  }
  const data = XLSX.write(wb, { bookType: "xlsx", type: "array" }) as ArrayBuffer;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([data], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
}

export default function CollectionPage() {
  const [open, setOpen] = useState<{ id: string; init?: Case } | null>(null);
  const [ready, setReady] = useState(false);
  const [view, setView] = useState<View>("dash");
  const [who, setWho] = useState("");

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("id");
    if (id && /^[a-z0-9]{4,40}$/.test(id)) setOpen({ id });
    setWho(getWho());
    setReady(true);
  }, []);

  const go = useCallback((o: { id: string; init?: Case } | null) => {
    setOpen(o);
    setUrl(o?.id ?? null);
    window.scrollTo({ top: 0 });
  }, []);

  if (!ready) return <p className="muted">불러오는 중…</p>;
  return (
    <div className="cl">
      <div className="row no-print" style={{ justifyContent: "space-between" }}>
        <h1 style={{ margin: 0 }}>미납 법적조치</h1>
        <label className="cl-who row" style={{ margin: 0, fontWeight: 400 }}>
          <span className="small muted">작성자</span>
          <input
            value={who}
            placeholder="이름"
            onChange={(e) => {
              setWho(e.target.value);
              setWhoLS(e.target.value);
            }}
          />
        </label>
      </div>
      {open ? (
        <CaseEditor key={open.id} id={open.id} init={open.init} go={go} who={who} />
      ) : (
        <Main view={view} setView={setView} go={go} who={who} />
      )}
    </div>
  );
}

/* ================= 목록·대장 ================= */

function Main({ view, setView, go, who }: { view: View; setView: (v: View) => void; go: (o: { id: string; init?: Case } | null) => void; who: string }) {
  const [cases, setCases] = useState<Case[] | null>(null);
  const [status, setStatus] = useState<SyncStatus>("loading");
  const [reload, setReload] = useState(0);
  const [q, setQ] = useState("");
  const [trash, setTrash] = useState(false);
  const [mask, setMask] = useState(true);
  const [roster, setRoster] = useState<Roster | null>(null);

  useEffect(() => {
    let alive = true;
    setStatus("loading");
    loadList<Case>("cases").then(({ items, status }) => {
      if (!alive) return;
      setStatus(status);
      if (!items) return setCases(null);
      setCases(
        items
          .map((it) => normalizeCase(it.value, it.key.slice("cases:".length)))
          .filter((x): x is Case => !!x)
          .sort(byUnit),
      );
    });
    loadData<Roster>("roster").then(({ value }) => alive && setRoster(normalizeRoster(value)));
    return () => {
      alive = false;
    };
  }, [reload]);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (cases ?? [])
      .filter((c) => c.deleted === trash)
      .filter((c) => !s || [c.unit, c.owner, c.tenant, c.ownerPhone, c.tenantPhone].join(" ").toLowerCase().includes(s));
  }, [cases, q, trash]);
  const live = (cases ?? []).filter((c) => !c.deleted);
  const trashCount = (cases ?? []).length - live.length;

  function create() {
    const id = makeId();
    const c = newCase(id);
    c.history = [{ at: new Date().toISOString(), who, text: "사건 등록 (전기차단 단계)" }];
    go({ id, init: c });
  }

  function exportXlsx() {
    const list = shown;
    const sheets =
      view === "all" || view === "dash"
        ? LEDGERS.map((k) => ({ name: LEDGER_TITLE[k], grid: ledgerGrid(list, k, { mask }) }))
        : view === "roster" || view === "share" || view === "owners"
          ? []
          : [{ name: LEDGER_TITLE[view], grid: ledgerGrid(list, view, { mask }) }];
    if (!sheets.length) return;
    const title = view === "all" || view === "dash" ? "미납 법적조치 대장" : LEDGER_TITLE[view as LedgerKey];
    void saveXlsx(`${title}_${today()}${mask ? "_연락처가림" : ""}.xlsx`, sheets);
  }

  return (
    <>
      <div className="cl-tabs no-print">
        {(Object.keys(VIEW_LABEL) as View[]).map((v) => (
          <button key={v} className={view === v ? "on" : ""} onClick={() => setView(v)}>
            {VIEW_LABEL[v]}
            {LEDGERS.includes(v as LedgerKey) && <span className="cnt">{live.filter((c) => inLedger(c, v as LedgerKey)).length}</span>}
            {v === "all" && <span className="cnt">{live.length}</span>}
          </button>
        ))}
      </div>

      {view === "owners" ? (
        <OwnerView />
      ) : view === "roster" ? (
        <RosterView />
      ) : view === "share" ? (
        cases == null ? <p className="muted">불러오는 중…</p> : <ShareTab cases={live} who={who} />
      ) : (
        <>
          <div className="row toolbar no-print">
            <button onClick={create}>+ 새 사건</button>
            <input placeholder="호실·이름·전화 검색" value={q} onChange={(e) => setQ(e.target.value)} />
            <label className="row" style={{ margin: 0, fontWeight: 400 }}>
              <input type="checkbox" checked={mask} onChange={(e) => setMask(e.target.checked)} /> 연락처 가리기
            </label>
            <button className="ghost" onClick={exportXlsx}>엑셀 저장</button>
            <button className="ghost" onClick={() => window.print()}>인쇄</button>
            <button className="ghost" onClick={() => setTrash(!trash)}>{trash ? "휴지통 닫기" : `휴지통 (${trashCount})`}</button>
            <SyncBadge status={status} onRetry={() => setReload((n) => n + 1)} />
          </div>
          {cases == null ? (
            <p className="muted">{status === "loading" ? "불러오는 중…" : "서버에서 사건 목록을 불러오지 못했습니다."}</p>
          ) : view === "dash" ? (
            <Dashboard cases={live} roster={roster} go={go} setView={setView} />
          ) : view === "all" ? (
            <AllTable cases={shown} mask={mask} go={go} />
          ) : (
            <LedgerTable k={view} cases={shown} mask={mask} go={go} />
          )}
        </>
      )}
    </>
  );
}

function Dashboard({ cases, roster, go, setView }: { cases: Case[]; roster: Roster | null; go: (o: { id: string } | null) => void; setView: (v: View) => void }) {
  const count = (s: Stage) => cases.filter((c) => c.stage === s);
  const open = cases.filter((c) => c.stage !== "closed");
  const total = open.reduce((a, c) => a + num(c.amount), 0);
  const recovered = cases.reduce((a, c) => a + num(c.auction?.distAmount ?? ""), 0);
  const alerts = cases.flatMap((c) => alertsOf(c)).sort((a, b) => a.date.localeCompare(b.date));
  const ralerts = roster ? rosterAlerts(roster) : [];
  return (
    <div className="stack" style={{ marginTop: 0 }}>
      <div className="stats">
        <div className="stat">
          <div className="label">진행 중 사건 / 미납금 합계</div>
          <div className="value">{open.length}건 · {won(total) || 0}원</div>
        </div>
        {(["cutoff", "certified", "order", "auction"] as const).map((s) => (
          <div className="stat" key={s} style={{ cursor: "pointer" }} onClick={() => setView(s)}>
            <div className="label">{STAGE_LABEL[s]} 단계</div>
            <div className="value">{count(s).length}건 · {won(count(s).reduce((a, c) => a + num(c.amount), 0)) || 0}원</div>
          </div>
        ))}
        <div className="stat">
          <div className="label">종결 / 보류 · 경매 배당 회수액</div>
          <div className="value">{count("closed").length} / {count("hold").length}건 · {won(recovered) || 0}원</div>
        </div>
      </div>
      <div className="card">
        <h2>다가오는 기한</h2>
        {alerts.length === 0 ? (
          <p className="muted small">30일 안에 챙길 기한이 없습니다. (단전 예정일, 내용증명 납부 기한, 지급명령 이의기간, 배당요구 종기, 소멸시효를 봅니다)</p>
        ) : (
          <ul className="cl-alerts">
            {alerts.map((a, i) => (
              <li key={i} className={a.level}>
                <span className="d">{a.date}</span>
                <a onClick={() => go({ id: a.caseId })}>{a.unit || "(호실 미입력)"}호</a>
                <span>{a.text}</span>
                {a.level === "due" && <span className="error small">지남/오늘</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="card">
        <h2>세대 명부 알림</h2>
        {ralerts.length === 0 ? (
          <p className="muted small">전출 후 할인 정리, 증빙 재확인(30일 안) 알림이 없습니다.</p>
        ) : (
          <ul className="cl-alerts">
            {ralerts.map((a) => (
              <li key={a.id + a.text}>
                <a onClick={() => setView("roster")}>{a.unit}호</a>
                <span>{a.text}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="muted small">법 절차 기한(이의신청 2주, 소멸시효 3년 등)은 일반적인 기준입니다. 실제 기한은 담당 변호사와 확인하세요.</p>
    </div>
  );
}

function StageTag({ s }: { s: Stage }) {
  return <span className={`cl-stage s-${s}`}>{STAGE_LABEL[s]}</span>;
}

function Common({ c, mask }: { c: Case; mask: boolean }) {
  const ph = (p: string) => (mask ? maskPhone(p) : p);
  return (
    <>
      <td className="nowrap"><b>{c.unit}</b></td>
      <td>
        {c.owner}
        {c.tenant && <div className="muted small">입주 {c.tenant}</div>}
      </td>
      <td className="nowrap small">
        {c.ownerPhone && <div>{ph(c.ownerPhone)}</div>}
        {c.tenantPhone && <div className="muted">입주 {ph(c.tenantPhone)}</div>}
      </td>
      <td className="right nowrap">
        {money(c.amount)}
        {c.amountDate && <div className="muted small">{c.amountDate}</div>}
      </td>
    </>
  );
}

function AllTable({ cases, mask, go }: { cases: Case[]; mask: boolean; go: (o: { id: string } | null) => void }) {
  return (
    <div className="card cl-wrap">
      <div className="cl-print-title">미납 법적조치 전체 사건 ({today()})</div>
      <table className="table cl-table">
        <thead>
          <tr>
            <th>호실</th><th>소유주/입주자</th><th>연락처</th><th className="right">미납금</th><th>진행 단계</th><th>최근 기록</th>
          </tr>
        </thead>
        <tbody>
          {cases.length === 0 && (
            <tr><td colSpan={6} className="muted">사건이 없습니다. ‘+ 새 사건’으로 등록하세요.</td></tr>
          )}
          {cases.map((c) => {
            const h = c.history.at(-1);
            return (
              <tr key={c.id} className="click" onClick={() => go({ id: c.id })}>
                <Common c={c} mask={mask} />
                <td><StageTag s={c.stage} /></td>
                <td className="small">{h ? `${h.at.slice(0, 10)} ${h.text}` : ""}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function cellText(f: Field, v: string) {
  return f.type === "money" ? money(v) : v;
}

function LedgerTable({ k, cases, mask, go }: { k: LedgerKey; cases: Case[]; mask: boolean; go: (o: { id: string } | null) => void }) {
  const cols = FIELDS[k].filter((f) => f.list);
  const rows = cases.filter((c) => inLedger(c, k)).flatMap((c) => (k === "certified" ? c.certified : [c[k] as Row]).map((r, i) => ({ c, r, i })));
  return (
    <div className="card cl-wrap">
      <div className="cl-print-title">{LEDGER_TITLE[k]} ({today()})</div>
      <p className="muted small no-print" style={{ marginTop: 0 }}>
        화면에는 주요 칸만 보입니다. 엑셀 저장에는 모든 칸이 들어갑니다. 줄을 누르면 사건 카드가 열립니다.
      </p>
      <table className="table cl-table">
        <thead>
          <tr>
            <th>호실</th><th>소유주/입주자</th><th>연락처</th><th className="right">미납금</th>
            {cols.map((f) => <th key={f.k} className={f.type === "money" ? "right" : ""}>{f.label}</th>)}
            {k === "auction" && <th className="right">미회수 잔액</th>}
            <th>단계</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr><td colSpan={cols.length + 6} className="muted">이 대장에 올라온 사건이 없습니다. 사건 카드에서 ‘{STAGE_LABEL[k]}’ 기록을 추가하면 여기에 나옵니다.</td></tr>
          )}
          {rows.map(({ c, r, i }) => (
            <tr key={c.id + i} className="click" onClick={() => go({ id: c.id })}>
              <Common c={c} mask={mask} />
              {cols.map((f) => (
                <td key={f.k} className={f.type === "money" ? "right nowrap" : f.type === "date" ? "nowrap" : ""}>{cellText(f, r[f.k] ?? "")}</td>
              ))}
              {k === "auction" && <td className="right nowrap">{won(remaining(c))}</td>}
              <td><StageTag s={c.stage} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ================= 사건 카드 ================= */

const NEXT: Partial<Record<LedgerKey, LedgerKey>> = { cutoff: "certified", certified: "order", order: "auction" };

function CaseEditor({ id, init, go, who }: { id: string; init?: Case; go: (o: { id: string; init?: Case } | null) => void; who: string }) {
  const KEY = keyOf(id);
  const [c, setC] = useState<Case | null>(null);
  const [status, setStatus] = useState<SyncStatus>("loading");
  const [loadFail, setLoadFail] = useState<SyncStatus | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [reload, setReload] = useState(0);
  const [owners, setOwners] = useState<Meeting["owners"]>([]);
  const [residents, setResidents] = useState<Resident[]>([]);
  const [rosterOwners, setRosterOwners] = useState<OwnerEntry[]>([]);
  const [fillMsg, setFillMsg] = useState("");
  const [summary, setSummary] = useState(false);
  const skipSave = useRef(true);
  const initRef = useRef(init);
  const latest = useRef<Case | null>(null);
  latest.current = c;

  useEffect(() => {
    let alive = true;
    setStatus("loading");
    loadData<Case>(KEY).then(({ value, status }) => {
      if (!alive) return;
      setStatus(status);
      if (status !== "server") return setLoadFail(status);
      setLoadFail(null);
      const loaded = normalizeCase(value, id);
      if (loaded) {
        skipSave.current = true;
        setC(loaded);
      } else if (initRef.current) {
        skipSave.current = false; // 새 사건: 바로 저장해 목록에 나오게
        setC(initRef.current);
        initRef.current = undefined;
      } else setNotFound(true);
    });
    loadData<Meeting>("meeting:current").then(({ value }) => alive && setOwners(value?.owners ?? []));
    loadData<Roster>("roster").then(({ value }) => {
      if (!alive) return;
      const r = normalizeRoster(value);
      setResidents(r?.residents ?? []);
      setRosterOwners(r?.owners ?? []);
    });
    return () => {
      alive = false;
    };
  }, [KEY, id, reload]);

  useEffect(() => {
    if (!c) return;
    if (skipSave.current) {
      skipSave.current = false;
      return;
    }
    queueSave(KEY, c, setStatus);
  }, [c, KEY]);

  if (loadFail)
    return (
      <div className="card">
        <p className="warn">사건을 서버에서 불러오지 못해 편집할 수 없습니다. (내용이 덮어써지지 않도록 막아 두었습니다)</p>
        <div className="row">
          <SyncBadge status={loadFail} onRetry={() => setReload((n) => n + 1)} />
          <button className="ghost" onClick={() => go(null)}>목록으로</button>
        </div>
      </div>
    );
  if (notFound)
    return (
      <div className="card">
        <p>이 사건을 찾을 수 없습니다.</p>
        <button className="ghost" onClick={() => go(null)}>목록으로</button>
      </div>
    );
  if (!c) return <p className="muted">불러오는 중…</p>;

  const entry = (text: string) => ({ at: new Date().toISOString(), who, text });
  const set = (patch: Partial<Case>) => setC({ ...c, ...patch });
  const log = (patch: Partial<Case>, text: string) => setC({ ...c, ...patch, history: [...c.history, entry(text)] });

  function fillFromRoster(quiet = false) {
    const u = normUnit(c!.unit);
    if (!u) return quiet || setFillMsg("호실을 먼저 입력하세요.");
    // 소유주: 미납 법적조치의 소유주 명부 → 없으면 총회 준비의 구분소유자 명부
    const ro = rosterOwners.find((x) => normUnit(x.unit) === u && x.name);
    const mo = owners.find((x) => normUnit(x.unit) === u && x.name);
    const o = ro ?? mo;
    const r = residents.filter((x) => normUnit(x.unit) === u && isCurrent(x) && x.name).at(-1);
    if (!o && !r) {
      if (!quiet) setFillMsg(`${u}호는 소유주 명부와 세대 명부에 이름이 없습니다. ‘소유주 명부’ 탭에서 먼저 입력하거나 엑셀로 붙여넣으세요.`);
      return;
    }
    setC({
      ...c!,
      unit: u,
      owner: o?.name || c!.owner,
      ownerPhone: o?.phone || c!.ownerPhone,
      address: o?.address || c!.address,
      tenant: r?.name || c!.tenant,
      tenantPhone: r?.phone || c!.tenantPhone,
    });
    setFillMsg([o && (ro ? "소유주(소유주 명부)" : "소유주(총회 준비 명부)"), r && "입주자(세대 명부)"].filter(Boolean).join(", ") + "를 채웠습니다.");
  }

  function addLedger(k: LedgerKey, from?: LedgerKey) {
    const patch: Partial<Case> = { stage: k };
    if (k === "certified") {
      const row = emptyRow("certified");
      row.round = `${c!.certified.length + 1}차`;
      row.claimAmount = c!.amount;
      row.claimDate = c!.amountDate;
      row.recipientAddr = c!.address;
      row.recipient = "소유주";
      patch.certified = [...c!.certified, row];
    } else if (!c![k]) {
      const row = emptyRow(k);
      if (k === "order") {
        row.debtor = c!.owner;
        row.debtorAddr = c!.address;
        row.principal = c!.amount;
      }
      if (k === "auction" && c!.order?.finalDate) row.title = `지급명령 ${c!.order.caseNo} (${c!.order.finalDate} 확정)`;
      patch[k] = row;
    }
    if (from && c![from] && from !== "certified") {
      const fu = FIELDS[from].find((f) => f.k === "followUp");
      const pick = fu?.options?.find((o) => o.includes(STAGE_LABEL[k]));
      if (pick) patch[from] = { ...(c![from] as Row), followUp: pick };
    }
    log(patch, from ? `${STAGE_LABEL[from]} → ${STAGE_LABEL[k]}(으)로 이관` : `${STAGE_LABEL[k]} 기록 추가`);
  }

  const stageOrder: Stage[] = ["cutoff", "certified", "order", "auction"];

  return (
    <>
      <div className="row toolbar no-print">
        <button className="ghost" onClick={() => go(null)}>← 목록</button>
        <SyncBadge status={status} onRetry={() => setReload((n) => n + 1)} />
        {c.deleted ? (
          <>
            <span className="error">휴지통에 있는 사건</span>
            <button className="ghost" onClick={() => log({ deleted: false }, "휴지통에서 복구")}>복구</button>
          </>
        ) : (
          <button className="ghost danger" onClick={() => confirm("이 사건을 휴지통으로 옮길까요?") && log({ deleted: true }, "휴지통으로 이동")}>휴지통으로</button>
        )}
        <button className="ghost" onClick={() => setSummary(!summary)}>{summary ? "편집 화면으로" : "사건 요약서"}</button>
        <button className="ghost" onClick={() => window.print()}>{summary ? "요약서 인쇄" : "사건 인쇄"}</button>
      </div>
      {summary ? (
        <CaseSummary c={c} onDownload={async (a) => { const e = await downloadAttachment(a); if (e) alert(e); }} />
      ) : (
      <>

      <div className="card">
        <h2>
          <span>{c.unit ? `${c.unit}호` : "새 사건"} 미납 사건 카드</span>
        </h2>
        <div className="cl-steps">
          {stageOrder.map((s, i) => (
            <span key={s} className="row" style={{ margin: 0, gap: 6 }}>
              {i > 0 && <span className="arrow">→</span>}
              <span className={`step ${c.stage === s ? "on" : inLedger(c, s as LedgerKey) ? "done" : ""}`}>{STAGE_LABEL[s]}</span>
            </span>
          ))}
          <span className="arrow">·</span>
          <label className="row" style={{ margin: 0 }}>
            <span className="small muted">현재 단계</span>
            <select
              className="cl-in"
              style={{ width: "auto" }}
              value={c.stage}
              onChange={(e) => log({ stage: e.target.value as Stage }, `단계 변경: ${STAGE_LABEL[c.stage]} → ${STAGE_LABEL[e.target.value as Stage]}`)}
            >
              {(Object.keys(STAGE_LABEL) as Stage[]).map((s) => (
                <option key={s} value={s}>{STAGE_LABEL[s]}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="cl-form">
          <F label="호실">
            <input
              value={c.unit}
              list="cl-units"
              onChange={(e) => set({ unit: e.target.value })}
              onBlur={() => !c.owner && !c.tenant && fillFromRoster(true)}
              placeholder="예: 1107"
            />
            <datalist id="cl-units">
              {[...new Set([...rosterOwners, ...owners].map((o) => normUnit(o.unit)).filter(Boolean))].sort((a, b) => a.localeCompare(b, "ko", { numeric: true })).map((u) => (
                <option key={u} value={u} />
              ))}
            </datalist>
          </F>
          <div className="f" style={{ justifyContent: "flex-end" }}>
            <button className="ghost no-print" onClick={() => fillFromRoster()}>명부에서 불러오기</button>
          </div>
          <F label="소유주"><input value={c.owner} onChange={(e) => set({ owner: e.target.value })} /></F>
          <F label="소유주 연락처"><input value={c.ownerPhone} onChange={(e) => set({ ownerPhone: e.target.value })} /></F>
          <F label="입주자"><input value={c.tenant} onChange={(e) => set({ tenant: e.target.value })} /></F>
          <F label="입주자 연락처"><input value={c.tenantPhone} onChange={(e) => set({ tenantPhone: e.target.value })} /></F>
          <F label="송달 주소" wide><input value={c.address} onChange={(e) => set({ address: e.target.value })} /></F>
          <F label="미납금(원)"><input inputMode="numeric" value={c.amount} onChange={(e) => set({ amount: e.target.value })} onBlur={() => set({ amount: money(c.amount) })} /></F>
          <F label="미납금 기준일"><input type="date" value={c.amountDate} onChange={(e) => set({ amountDate: e.target.value })} /></F>
          <F label="미납 개월"><input value={c.months} onChange={(e) => set({ months: e.target.value })} /></F>
          <F label="가장 오래된 미납월"><input type="month" value={c.firstUnpaid} onChange={(e) => set({ firstUnpaid: e.target.value })} /></F>
        </div>
        {fillMsg && <p className="muted small">{fillMsg}</p>}
      </div>

      {/* ① 전기차단 */}
      <Section title="① 전기차단" has={!!c.cutoff} onAdd={() => addLedger("cutoff")}
        next={c.cutoff && !inLedger(c, "certified") ? () => addLedger("certified", "cutoff") : undefined}>
        {c.cutoff && <RowForm k="cutoff" row={c.cutoff} onChange={(r) => set({ cutoff: r })} />}
      </Section>

      {/* ② 내용증명 (여러 차수) */}
      <Section title="② 내용증명" has={c.certified.length > 0} onAdd={() => addLedger("certified")} addLabel="+ 내용증명 추가"
        next={c.certified.length > 0 && !c.order ? () => addLedger("order") : undefined}>
        {c.certified.map((r, i) => (
          <div key={i} className={i ? "cl-sub" : ""}>
            <div className="row" style={{ justifyContent: "space-between" }}>
              <b>{r.round || `${i + 1}번째`} 발송</b>
              <button className="ghost small danger no-print" onClick={() => confirm("이 발송 기록을 지울까요?") && log({ certified: c.certified.filter((_, j) => j !== i) }, `내용증명 ${r.round} 기록 삭제`)}>삭제</button>
            </div>
            <RowForm k="certified" row={r} onChange={(nr) => set({ certified: c.certified.map((x, j) => (j === i ? nr : x)) })} />
          </div>
        ))}
      </Section>

      {/* ③ 지급명령 */}
      <Section title="③ 지급명령" has={!!c.order} onAdd={() => addLedger("order")}
        next={c.order && !c.auction ? () => addLedger("auction", "order") : undefined}>
        {c.order && (
          <>
            <RowForm k="order" row={c.order} onChange={(r) => set({ order: r })} />
            <p className="muted small">청구 합계: {won(num(c.order.principal) + num(c.order.interest) + num(c.order.procCost)) || 0}원 · 정본 송달 후 2주 안에 이의신청이 없으면 확정됩니다(변호사 확인).</p>
          </>
        )}
      </Section>

      {/* ④ 경매 */}
      <Section title="④ 경매" has={!!c.auction} onAdd={() => addLedger("auction")}>
        {c.auction && (
          <>
            <RowForm k="auction" row={c.auction} onChange={(r) => set({ auction: r })} />
            <p className="muted small">미회수 잔액(미납금 − 배당액): {won(remaining(c)) || 0}원</p>
          </>
        )}
      </Section>

      <div className="card cl-sec">
        <h2>메모</h2>
        <div className="cl-form">
          <F label="관리단 메모 (변호사 공유 링크에 보임)" wide><textarea value={c.lawyerNote} onChange={(e) => set({ lawyerNote: e.target.value })} /></F>
          <F label="내부 메모 (변호사 공유 제외)" wide><textarea value={c.memo} onChange={(e) => set({ memo: e.target.value })} /></F>
        </div>
      </div>

      <CaseFiles
        c={c}
        who={who}
        current={() => latest.current?.attachments ?? []}
        onChange={(attachments, text) =>
          setC((prev) => (prev ? { ...prev, attachments, history: text ? [...prev.history, { at: new Date().toISOString(), who, text }] : prev.history } : prev))
        }
      />
      <CaseShares c={c} who={who} />

      <div className="card cl-sec">
        <h2>처리 이력</h2>
        {c.history.length === 0 ? (
          <p className="muted small">아직 이력이 없습니다.</p>
        ) : (
          <ul className="cl-hist">
            {[...c.history].reverse().map((h, i) => (
              <li key={i}>
                <span className="t">{h.at.slice(0, 16).replace("T", " ")}</span>
                {h.who && <b>{h.who} </b>}
                {h.text}
              </li>
            ))}
          </ul>
        )}
      </div>
      </>
      )}
    </>
  );
}

function F({ label, wide, children }: { label: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <label className={`f ${wide ? "wide" : ""}`}>
      <span>{label}</span>
      {children}
    </label>
  );
}

function Section({ title, has, onAdd, addLabel, next, children }: { title: string; has: boolean; onAdd: () => void; addLabel?: string; next?: () => void; children: React.ReactNode }) {
  return (
    <div className="card cl-sec">
      <h2>
        <span>{title}</span>
        <span className="row no-print" style={{ margin: 0 }}>
          {(!has || addLabel) && (
            <button className="ghost small" onClick={onAdd}>{addLabel ?? `+ ${title.slice(2)} 기록 시작`}</button>
          )}
          {next && <button className="small" onClick={next}>다음 단계로 이관 →</button>}
        </span>
      </h2>
      {has ? children : <p className="muted small">아직 이 단계 기록이 없습니다. 건너뛰어도 됩니다.</p>}
    </div>
  );
}

function RowForm({ k, row, onChange }: { k: LedgerKey; row: Row; onChange: (r: Row) => void }) {
  return (
    <div className="cl-form">
      {FIELDS[k].map((f) => {
        const v = row[f.k] ?? "";
        const put = (nv: string) => onChange({ ...row, [f.k]: nv });
        return (
          <F key={f.k} label={f.label} wide={f.type === "note"}>
            {f.type === "select" ? (
              <select value={v} onChange={(e) => put(e.target.value)}>
                <option value="">선택</option>
                {f.options!.map((o) => <option key={o}>{o}</option>)}
                {v && !f.options!.includes(v) && <option>{v}</option>}
              </select>
            ) : f.type === "note" ? (
              <textarea value={v} onChange={(e) => put(e.target.value)} />
            ) : f.type === "date" ? (
              <input type="date" value={v} onChange={(e) => put(e.target.value)} />
            ) : f.type === "money" ? (
              <input inputMode="numeric" value={v} onChange={(e) => put(e.target.value)} onBlur={() => put(money(v))} />
            ) : (
              <input value={v} onChange={(e) => put(e.target.value)} />
            )}
          </F>
        );
      })}
    </div>
  );
}

/* ================= 세대 명부 ================= */

function RosterView() {
  const [roster, setRoster] = useState<Roster | null>(null);
  const [status, setStatus] = useState<SyncStatus>("loading");
  const [reload, setReload] = useState(0);
  const [filter, setFilter] = useState<"current" | "discount" | "all">("current");
  const [paste, setPaste] = useState<string | null>(null);
  const [newType, setNewType] = useState("");
  const [month, setMonth] = useState(today().slice(0, 7));
  const skipSave = useRef(true);

  useEffect(() => {
    let alive = true;
    setStatus("loading");
    loadData<Roster>("roster").then(({ value, status }) => {
      if (!alive) return;
      setStatus(status);
      if (status !== "server") return setRoster(null);
      const r = normalizeRoster(value);
      skipSave.current = !!r; // 처음이면 받은 할인 세대를 넣고 바로 저장
      setRoster(r ?? seedRoster());
    });
    return () => {
      alive = false;
    };
  }, [reload]);

  useEffect(() => {
    if (!roster) return;
    if (skipSave.current) {
      skipSave.current = false;
      return;
    }
    queueSave("roster", roster, setStatus);
  }, [roster]);

  if (!roster)
    return (
      <div className="row">
        {status === "loading" ? <p className="muted">불러오는 중…</p> : <p className="warn">세대 명부를 불러오지 못했습니다.</p>}
        <SyncBadge status={status} onRetry={() => setReload((n) => n + 1)} />
      </div>
    );

  const now = today();
  const list = roster.residents
    .filter((r) => (filter === "all" ? true : filter === "current" ? isCurrent(r, now) : !!r.discount))
    .sort(byUnit);
  const upd = (id: string, patch: Partial<Resident>) =>
    setRoster({ ...roster, residents: roster.residents.map((r) => (r.id === id ? { ...r, ...patch } : r)) });
  const del = (id: string) => setRoster({ ...roster, residents: roster.residents.filter((r) => r.id !== id) });

  // 해당 월에 할인 받는 세대
  const inMonth = (r: Resident) =>
    !!r.discount && (!r.discountFrom || r.discountFrom <= month) && (!r.discountTo || r.discountTo >= month) && (!r.moveIn || r.moveIn.slice(0, 7) <= month) && (!r.moveOut || r.moveOut.slice(0, 7) >= month);
  const monthList = roster.residents.filter(inMonth).sort(byUnit);

  function exportXlsx() {
    const head = ["호실", "입주자", "연락처", "전입일", "전출일", "할인 종류", "할인 시작월", "할인 종료월", "증빙 확인일", "다음 확인일", "월 할인액", "비고"];
    const grid = [head, ...list.map((r) => [r.unit, r.name, r.phone, r.moveIn, r.moveOut, r.discount, r.discountFrom, r.discountTo, r.checkedAt, r.nextCheck, money(r.discountAmount), r.note])];
    const mgrid = [["호실", "입주자", "할인 종류", "월 할인액"], ...monthList.map((r) => [r.unit, r.name, r.discount, money(r.discountAmount)]), ["합계", "", `${monthList.length}세대`, won(monthList.reduce((a, r) => a + num(r.discountAmount), 0))]];
    void saveXlsx(`세대명부_${now}.xlsx`, [
      { name: "세대 명부", grid },
      { name: `할인 세대 ${month}`, grid: mgrid },
    ]);
  }

  return (
    <>
      <div className="row toolbar no-print">
        <button onClick={() => setRoster({ ...roster, residents: [...roster.residents, emptyResident()] })}>+ 세대 추가</button>
        <button className="ghost" onClick={() => setPaste(paste == null ? "" : null)}>엑셀 붙여넣기</button>
        <select className="cl-in" style={{ width: "auto" }} value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
          <option value="current">현재 거주</option>
          <option value="discount">할인 세대</option>
          <option value="all">전체(전출 포함)</option>
        </select>
        <button className="ghost" onClick={exportXlsx}>엑셀 저장</button>
        <button className="ghost" onClick={() => window.print()}>인쇄</button>
        <SyncBadge status={status} onRetry={() => setReload((n) => n + 1)} />
      </div>
      <p className="warn small no-print" style={{ paddingLeft: 8 }}>
        할인(수급·장애) 정보는 민감한 개인정보입니다. 이 화면은 관리자만 보고, 변호사 공유·미납 대장 엑셀에는 들어가지 않습니다. 장애 종류·등급 같은 세부 내용은 적지 마세요.
      </p>

      {paste != null && (
        <div className="card no-print" style={{ marginTop: 12 }}>
          <p className="small" style={{ marginTop: 0 }}>엑셀에서 <b>호실 | 이름 | 연락처 | 전입일 | 전출일 | 할인 종류</b> 순서로 복사해 붙여넣으세요. 첫 줄이 제목이면 건너뜁니다.</p>
          <textarea className="cl-paste" value={paste} onChange={(e) => setPaste(e.target.value)} />
          <div className="row">
            <button
              onClick={() => {
                const add = parseRosterPaste(paste).filter((r) => r.unit);
                setRoster({ ...roster, residents: [...roster.residents, ...add] });
                setPaste(null);
              }}
            >
              {parseRosterPaste(paste).filter((r) => r.unit).length}세대 추가
            </button>
            <button className="ghost" onClick={() => setPaste(null)}>닫기</button>
          </div>
        </div>
      )}

      <div className="card cl-wrap" style={{ marginTop: 12 }}>
        <div className="cl-print-title">세대 명부 ({now})</div>
        <table className="table cl-table cl-roster">
          <thead>
            <tr>
              <th>호실</th><th>입주자</th><th>연락처</th><th>전입일</th><th>전출일</th><th>할인 종류</th><th>할인 시작월</th><th>종료월</th><th>증빙 확인일</th><th>다음 확인일</th><th>월 할인액</th><th>비고</th><th className="no-print"></th>
            </tr>
          </thead>
          <tbody>
            {list.length === 0 && (
              <tr><td colSpan={13} className="muted">세대가 없습니다.</td></tr>
            )}
            {list.map((r) => (
              <tr key={r.id} className={`${isCurrent(r, now) ? "" : "gone"} ${r.discount ? "disc" : ""}`}>
                <td><input className="unit" value={r.unit} onChange={(e) => upd(r.id, { unit: e.target.value })} /></td>
                <td><input className="name" value={r.name} onChange={(e) => upd(r.id, { name: e.target.value })} /></td>
                <td><input className="phone" value={r.phone} onChange={(e) => upd(r.id, { phone: e.target.value })} /></td>
                <td><input type="date" value={r.moveIn} onChange={(e) => upd(r.id, { moveIn: e.target.value })} /></td>
                <td>
                  <input
                    type="date"
                    value={r.moveOut}
                    onChange={(e) => {
                      const mo = e.target.value;
                      // 전출하면 할인도 전출월로 끝낸다
                      upd(r.id, { moveOut: mo, ...(r.discount && mo && (!r.discountTo || r.discountTo > mo.slice(0, 7)) ? { discountTo: mo.slice(0, 7) } : {}) });
                    }}
                  />
                </td>
                <td>
                  <select value={r.discount} onChange={(e) => upd(r.id, { discount: e.target.value })}>
                    <option value="">없음</option>
                    {roster.discountTypes.map((t) => <option key={t}>{t}</option>)}
                    {r.discount && !roster.discountTypes.includes(r.discount) && <option>{r.discount}</option>}
                  </select>
                </td>
                <td><input type="month" value={r.discountFrom} onChange={(e) => upd(r.id, { discountFrom: e.target.value })} /></td>
                <td><input type="month" value={r.discountTo} onChange={(e) => upd(r.id, { discountTo: e.target.value })} /></td>
                <td><input type="date" value={r.checkedAt} onChange={(e) => upd(r.id, { checkedAt: e.target.value })} /></td>
                <td><input type="date" value={r.nextCheck} onChange={(e) => upd(r.id, { nextCheck: e.target.value })} /></td>
                <td><input inputMode="numeric" value={r.discountAmount} onChange={(e) => upd(r.id, { discountAmount: e.target.value })} onBlur={() => upd(r.id, { discountAmount: money(r.discountAmount) })} /></td>
                <td><input value={r.note} onChange={(e) => upd(r.id, { note: e.target.value })} /></td>
                <td className="no-print">
                  <button className="ghost small danger" onClick={() => confirm(`${r.unit}호 ${r.name} 줄을 지울까요? (이사 간 세대는 지우지 말고 전출일을 넣으세요)`) && del(r.id)}>삭제</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="muted small no-print">같은 호실에 새 입주자가 오면 기존 줄에 전출일을 넣고 ‘+ 세대 추가’로 새 줄을 만드세요. 거주 이력이 남습니다.</p>
      </div>

      <div className="card cl-sec">
        <h2>
          <span>월별 할인 세대 현황</span>
          <input type="month" className="cl-in no-print" style={{ width: "auto" }} value={month} onChange={(e) => setMonth(e.target.value)} />
        </h2>
        <table className="table cl-table" style={{ maxWidth: 560 }}>
          <thead>
            <tr><th>호실</th><th>입주자</th><th>할인 종류</th><th className="right">월 할인액</th></tr>
          </thead>
          <tbody>
            {monthList.map((r) => (
              <tr key={r.id}><td>{r.unit}</td><td>{r.name}</td><td>{r.discount}</td><td className="right">{money(r.discountAmount)}</td></tr>
            ))}
            <tr>
              <th>합계</th><th></th><th>{monthList.length}세대</th>
              <th className="right">{won(monthList.reduce((a, r) => a + num(r.discountAmount), 0))}</th>
            </tr>
          </tbody>
        </table>
        <div className="row no-print">
          <span className="small muted">할인 종류:</span>
          <div className="chips">
            {roster.discountTypes.map((t) => (
              <span className="chip" key={t}>
                {t}
                <button
                  className="ghost small"
                  disabled={roster.residents.some((r) => r.discount === t)}
                  title="이 할인을 쓰는 세대가 있으면 지울 수 없습니다"
                  onClick={() => setRoster({ ...roster, discountTypes: roster.discountTypes.filter((x) => x !== t) })}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
          <input className="cl-in" style={{ width: 140 }} placeholder="새 할인 종류" value={newType} onChange={(e) => setNewType(e.target.value)} />
          <button
            className="ghost small"
            onClick={() => {
              const t = newType.trim();
              if (t && !roster.discountTypes.includes(t)) setRoster({ ...roster, discountTypes: [...roster.discountTypes, t] });
              setNewType("");
            }}
          >
            추가
          </button>
        </div>
      </div>
    </>
  );
}

/* ================= 변호사 공유 ================= */

type ShareState = "ok" | "expired" | "revoked" | "locked";
const SHARE_STATE: Record<ShareState, string> = { ok: "열람 가능", expired: "기간 만료", revoked: "회수함", locked: "코드 오류로 잠김" };
function shareState(s: ShareInfo): ShareState {
  if (s.revoked) return "revoked";
  if (s.fails >= 10) return "locked";
  if (s.expires < today()) return "expired";
  return "ok";
}
async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** 새 공유 링크 만들기. 만든 직후 한 번만 열람코드를 보여 준다. */
function NewShare({ cases, preselect, who, onDone }: { cases: Case[]; preselect?: string[]; who: string; onDone: () => void }) {
  const [label, setLabel] = useState("");
  const [ids, setIds] = useState<string[]>(preselect ?? []);
  const [days, setDays] = useState(90);
  const [mask, setMask] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [made, setMade] = useState<{ url: string; code: string; expires: string } | null>(null);
  const [copied, setCopied] = useState("");
  const options = cases.filter((c) => c.stage !== "closed").sort(byUnit);

  async function submit() {
    setBusy(true);
    setError("");
    const r = await createShare({ label, caseIds: ids, days, mask, who });
    setBusy(false);
    if ("error" in r && r.error) return setError(r.error);
    if ("share" in r && r.share) {
      setMade({ url: shareUrl(r.share.token), code: r.code, expires: r.share.expires });
      onDone();
    }
  }

  if (made)
    return (
      <div className="cl-secret">
        <p style={{ marginTop: 0 }}><b>공유 링크를 만들었습니다.</b> 열람코드는 지금만 보입니다. 링크와 코드를 <b>서로 다른 방법</b>으로 보내세요 (예: 링크는 이메일, 코드는 문자).</p>
        <div className="row">
          <span className="small">링크</span> <code>{made.url}</code>
          <button className="ghost small" onClick={async () => setCopied((await copy(made.url)) ? "링크를 복사했습니다." : "복사하지 못했습니다. 직접 선택해 복사하세요.")}>복사</button>
        </div>
        <div className="row">
          <span className="small">열람코드</span> <code>{made.code}</code>
          <button className="ghost small" onClick={async () => setCopied((await copy(made.code)) ? "열람코드를 복사했습니다." : "복사하지 못했습니다. 직접 선택해 복사하세요.")}>복사</button>
        </div>
        <p className="small muted" style={{ marginBottom: 0 }}>{made.expires}까지 열람할 수 있습니다. {copied}</p>
      </div>
    );

  return (
    <div className="cl-share-new">
      <div className="cl-form">
        <F label="받는 사람 (예: 법무법인 ○○ 김변호사)"><input value={label} onChange={(e) => setLabel(e.target.value)} /></F>
        <F label="열람 기간">
          <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {[30, 60, 90, 180, 365].map((d) => <option key={d} value={d}>{d}일</option>)}
          </select>
        </F>
        <F label="연락처">
          <select value={mask ? "1" : "0"} onChange={(e) => setMask(e.target.value === "1")}>
            <option value="1">가리기 (010-****-1234)</option>
            <option value="0">그대로 보여 주기</option>
          </select>
        </F>
        {!preselect && (
          <div className="f wide">
            <span className="small muted" style={{ fontWeight: 600 }}>공유할 사건 ({ids.length}건 선택)</span>
            <div className="cl-caselist">
              {options.length === 0 && <span className="muted small">진행 중인 사건이 없습니다.</span>}
              {options.map((c) => (
                <label key={c.id}>
                  <input type="checkbox" checked={ids.includes(c.id)} onChange={(e) => setIds(e.target.checked ? [...ids, c.id] : ids.filter((x) => x !== c.id))} />
                  {c.unit}호 {c.owner} · {STAGE_LABEL[c.stage]} · {money(c.amount)}원
                </label>
              ))}
            </div>
          </div>
        )}
      </div>
      <div className="row">
        <button disabled={busy || !ids.length} onClick={submit}>{busy ? "만드는 중…" : "공유 링크 만들기"}</button>
        {error && <span className="error small">{error}</span>}
      </div>
      <p className="muted small" style={{ margin: 0 }}>변호사는 고른 사건만 읽기 전용으로 봅니다. 내부 메모, 작성자 이름, 공유하지 않은 첨부, 세대 명부(할인 정보)는 보이지 않습니다. 사건을 종결하면 그 사건은 링크에서 빠집니다.</p>
    </div>
  );
}

function ShareRow({ s, cases, onChange }: { s: ShareInfo; cases: Case[]; onChange: () => void }) {
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState("");
  const [newCode, setNewCode] = useState("");
  const st = shareState(s);
  const unitOf = (id: string) => cases.find((c) => c.id === id)?.unit ?? "(삭제됨)";
  async function act(action: "revoke" | "extend" | "newCode") {
    if (action === "revoke" && !confirm("이 링크를 회수할까요? 변호사가 더 이상 열 수 없습니다.")) return;
    const r = await patchShare(s.token, action, 30);
    if ("error" in r && r.error) return setMsg(r.error);
    if ("code" in r && r.code) setNewCode(r.code);
    setMsg(action === "revoke" ? "회수했습니다." : action === "extend" ? "오늘부터 30일로 연장했습니다." : "새 열람코드를 만들었습니다. 예전 코드는 더 이상 쓸 수 없습니다.");
    onChange();
  }
  return (
    <>
      <tr>
        <td>{s.label || <span className="muted">(이름 없음)</span>}<div className="muted small">{s.createdAt.slice(0, 10)} {s.createdBy}</div></td>
        <td className="small">{s.caseIds.map(unitOf).join(", ")}</td>
        <td className="nowrap">{s.expires}</td>
        <td><span className={`cl-stage ${st === "ok" ? "s-closed" : "s-cutoff"}`}>{SHARE_STATE[st]}</span>{s.mask && <div className="muted small">연락처 가림</div>}</td>
        <td className="nowrap small">
          {s.views.length}회{s.views.length > 0 && <div className="muted">최근 {s.views.at(-1)!.at.slice(0, 16).replace("T", " ")}</div>}
        </td>
        <td className="small">{s.notes.length ? `${s.notes.length}건` : ""}</td>
        <td className="no-print">
          <div className="row" style={{ margin: 0, gap: 4 }}>
            <button className="ghost small" onClick={() => setOpen(!open)}>{open ? "닫기" : "기록"}</button>
            <button className="ghost small" onClick={async () => setMsg((await copy(shareUrl(s.token))) ? "링크를 복사했습니다." : shareUrl(s.token))}>링크 복사</button>
            <button className="ghost small" onClick={() => act("extend")}>30일 연장</button>
            <button className="ghost small" onClick={() => act("newCode")}>코드 다시 만들기</button>
            {!s.revoked && <button className="ghost small danger" onClick={() => act("revoke")}>회수</button>}
          </div>
        </td>
      </tr>
      {(open || msg || newCode) && (
        <tr>
          <td colSpan={7} style={{ background: "#fafafa" }}>
            {msg && <p className="small" style={{ margin: "4px 0" }}>{msg}</p>}
            {newCode && <p className="small" style={{ margin: "4px 0" }}>새 열람코드: <code>{newCode}</code> (지금만 보입니다)</p>}
            {open && (
              <div className="grid2">
                <div>
                  <b className="small">열람 기록</b>
                  <ul className="cl-hist">
                    {s.views.length === 0 && <li className="muted">아직 열람하지 않았습니다.</li>}
                    {[...s.views].reverse().slice(0, 50).map((v, i) => (
                      <li key={i}><span className="t">{v.at.slice(0, 16).replace("T", " ")}</span>{v.ua.slice(0, 60)}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <b className="small">변호사 메모</b>
                  {s.notes.length === 0 && <p className="muted small">없음</p>}
                  {[...s.notes].reverse().map((n, i) => (
                    <div key={i} className="cl-note"><b>{unitOf(n.caseId)}호</b> <span className="muted small">{n.at.slice(0, 16).replace("T", " ")}</span>{"\n"}{n.text}</div>
                  ))}
                </div>
              </div>
            )}
          </td>
        </tr>
      )}
    </>
  );
}

function ShareTab({ cases, who }: { cases: Case[]; who: string }) {
  const [shares, setShares] = useState<ShareInfo[] | null>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [adding, setAdding] = useState(false);
  const [showOld, setShowOld] = useState(false);
  useEffect(() => {
    fetchShares().then((r) => {
      if (r.error) return setError(r.error);
      setShares(r.shares ?? []);
    });
  }, [reload]);
  const list = (shares ?? []).filter((s) => showOld || shareState(s) === "ok");
  return (
    <>
      <div className="row toolbar no-print">
        <button onClick={() => setAdding(!adding)}>{adding ? "닫기" : "+ 새 공유 링크"}</button>
        <label className="row" style={{ margin: 0, fontWeight: 400 }}>
          <input type="checkbox" checked={showOld} onChange={(e) => setShowOld(e.target.checked)} /> 만료·회수된 링크도 보기
        </label>
      </div>
      {adding && <NewShare key={reload} cases={cases} who={who} onDone={() => setReload((n) => n + 1)} />}
      {error && <p className="warn">{error}</p>}
      <div className="card cl-wrap" style={{ marginTop: 12 }}>
        <table className="table cl-table">
          <thead>
            <tr><th>받는 사람</th><th>사건(호실)</th><th>만료일</th><th>상태</th><th>열람</th><th>변호사 메모</th><th className="no-print"></th></tr>
          </thead>
          <tbody>
            {shares == null && !error && <tr><td colSpan={7} className="muted">불러오는 중…</td></tr>}
            {shares != null && list.length === 0 && <tr><td colSpan={7} className="muted">공유 링크가 없습니다.</td></tr>}
            {list.map((s) => <ShareRow key={s.token} s={s} cases={cases} onChange={() => setReload((n) => n + 1)} />)}
          </tbody>
        </table>
      </div>
      <p className="muted small">변호사에게는 사이트 비밀번호를 알려 주지 마세요. 공유 링크는 고른 사건만 읽기 전용으로 보여 주고, 언제든 회수할 수 있습니다.</p>
    </>
  );
}

/* ================= 사건 카드: 첨부·공유 ================= */

function CaseFiles({ c, who, onChange, current }: { c: Case; who: string; onChange: (attachments: Attachment[], text?: string) => void; current: () => Attachment[] }) {
  const [busy, setBusy] = useState<string>("");
  const [error, setError] = useState("");
  const [stage, setStage] = useState<string>(STAGE_LABEL[c.stage]);
  const input = useRef<HTMLInputElement>(null);

  async function add(files: FileList | null) {
    if (!files?.length) return;
    setError("");
    for (const f of Array.from(files)) {
      if (f.size > 50 * 1024 * 1024) {
        setError(`${f.name}: 50MB보다 큰 파일은 올릴 수 없습니다.`);
        continue;
      }
      try {
        setBusy(`${f.name} 올리는 중…`);
        const r = await uploadAttachment(c.id, f, (p) => setBusy(`${f.name} 올리는 중… ${Math.round(p)}%`));
        const a: Attachment = { id: makeId(), name: f.name, path: r.path, size: f.size, type: r.type, stage, at: new Date().toISOString(), who, shared: true };
        onChange([...current(), a], `첨부 추가: ${f.name}`);
      } catch (e) {
        const m = (e as Error).message || "";
        setError(/Blob|503|not-configured|저장소/.test(m) ? "첨부파일 저장소(Vercel Blob)가 연결되지 않았습니다. Vercel > Storage 에서 Blob 을 이 프로젝트에 연결해야 합니다." : `${f.name}: 올리지 못했습니다. ${m}`);
      }
    }
    setBusy("");
    if (input.current) input.current.value = "";
  }

  async function remove(a: Attachment) {
    if (!confirm(`${a.name} 파일을 지울까요? 되돌릴 수 없습니다.`)) return;
    const e = await deleteAttachment(a.path);
    if (e && !/찾을 수/.test(e)) return setError(e);
    onChange(current().filter((x) => x.id !== a.id), `첨부 삭제: ${a.name}`);
  }

  return (
    <div className="card cl-sec">
      <h2>
        <span>첨부파일</span>
        <span className="row no-print" style={{ margin: 0 }}>
          <select className="cl-in" style={{ width: "auto" }} value={stage} onChange={(e) => setStage(e.target.value)}>
            {["전기차단", "내용증명", "지급명령", "경매", "기타"].map((s) => <option key={s}>{s}</option>)}
          </select>
          <button className="ghost small" disabled={!!busy} onClick={() => input.current?.click()}>+ 파일 올리기</button>
          <input ref={input} type="file" multiple hidden onChange={(e) => add(e.target.files)} />
        </span>
      </h2>
      {busy && <p className="small muted">{busy}</p>}
      {error && <p className="error small">{error}</p>}
      {c.attachments.length === 0 ? (
        <p className="muted small">고지문 사진, 내용증명 사본·영수증, 결정문 등을 올려 두세요. (파일당 50MB까지)</p>
      ) : (
        <ul className="cl-files">
          {c.attachments.map((a) => (
            <li key={a.id}>
              <a onClick={async () => { const e = await downloadAttachment(a); if (e) setError(e); }}>{a.name}</a>
              <span className="muted small">{a.stage} · {fmtSize(a.size)} · {a.at.slice(0, 10)} {a.who}</span>
              <label className="row small no-print" style={{ margin: 0, fontWeight: 400 }}>
                <input type="checkbox" checked={a.shared} onChange={(e) => onChange(current().map((x) => (x.id === a.id ? { ...x, shared: e.target.checked } : x)), `첨부 ${a.name}: 변호사 공유 ${e.target.checked ? "켬" : "끔"}`)} />
                변호사 공유
              </label>
              <button className="ghost small danger no-print" onClick={() => remove(a)}>삭제</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function CaseShares({ c, who }: { c: Case; who: string }) {
  const [shares, setShares] = useState<ShareInfo[] | null>(null);
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    fetchShares().then((r) => {
      if (r.error) return setError(r.error);
      setShares((r.shares ?? []).filter((s) => s.caseIds.includes(c.id)));
    });
  }, [c.id, reload]);
  const notes = (shares ?? []).flatMap((s) => s.notes.filter((n) => n.caseId === c.id).map((n) => ({ ...n, label: s.label }))).sort((a, b) => b.at.localeCompare(a.at));
  return (
    <div className="card cl-sec no-print">
      <h2>
        <span>변호사 공유</span>
        <button className="ghost small" onClick={() => setAdding(!adding)}>{adding ? "닫기" : "이 사건 공유 링크 만들기"}</button>
      </h2>
      {adding && <NewShare cases={[c]} preselect={[c.id]} who={who} onDone={() => setReload((n) => n + 1)} />}
      {error && <p className="error small">{error}</p>}
      {shares && shares.length === 0 && !adding && <p className="muted small">이 사건을 공유한 링크가 없습니다. 여러 사건을 한 번에 보내려면 목록의 ‘변호사 공유’ 탭을 쓰세요.</p>}
      {shares && shares.length > 0 && (
        <ul className="cl-hist">
          {shares.map((s) => (
            <li key={s.token}>
              <b>{s.label || "(이름 없음)"}</b> · {SHARE_STATE[shareState(s)]} · {s.expires}까지 · 열람 {s.views.length}회
              {s.views.length > 0 && ` (최근 ${s.views.at(-1)!.at.slice(0, 10)})`}
            </li>
          ))}
        </ul>
      )}
      {notes.length > 0 && (
        <div style={{ marginTop: 8 }}>
          <b className="small">변호사 메모</b>
          {notes.map((n, i) => (
            <div key={i} className="cl-note"><span className="muted small">{n.at.slice(0, 16).replace("T", " ")} {n.label}</span>{"\n"}{n.text}</div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ================= 소유주 명부 ================= */

function OwnerBulk({ roster, onApply, onClose }: { roster: Roster; onApply: (r: Roster, msg: string) => void; onClose: () => void }) {
  const [text, setText] = useState("");
  const [excluded, setExcluded] = useState<Set<number>>(new Set());
  const parsed = useMemo(() => parseOwners(text, roster.owners.map((o) => o.unit)), [text, roster.owners]);
  const ok = (l: OwnerLine) => !l.errors.length && !excluded.has(l.line);
  const chosen = parsed.lines.filter(ok);
  const toggle = (n: number) => {
    const s = new Set(excluded);
    if (s.has(n)) s.delete(n);
    else s.add(n);
    setExcluded(s);
  };
  function apply() {
    const r = applyOwners(roster.owners, roster.residents, chosen.map((l) => l.row), { owner: emptyOwner, resident: (u) => emptyResident(u) });
    onApply(
      { ...roster, owners: r.owners, residents: r.residents },
      `소유주 ${r.added}곳 추가, ${r.updated}곳 갱신${r.tenants ? `, 입주자 ${r.tenants}명 세대 명부 반영` : ""}했습니다.`,
    );
    setText("");
    setExcluded(new Set());
  }
  return (
    <section className="card no-print" style={{ marginTop: 12 }}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h2 style={{ margin: 0 }}>벌크 입력 (엑셀에서 붙여넣기)</h2>
        <button className="ghost small" onClick={onClose}>닫기</button>
      </div>
      <p className="muted small">
        엑셀에서 여러 행을 복사해 붙여넣으세요. 첫 줄에 <b>호실 · 소유주 · 연락처 · 주소 · 입주자</b> 같은 제목이 있으면 제목을 보고 칸을 맞춥니다.
        제목이 없으면 <b>호실 · 소유주 · 연락처 · 주소 · 입주자 · 입주자 연락처 · 비고</b> 순서로 읽습니다. 같은 호실이 이미 있으면 채운 칸만 바꾸고, 입주자는 세대 명부에 들어갑니다.
      </p>
      <textarea
        className="cl-paste"
        value={text}
        placeholder={"호실\t소유주\t연락처\t주소\t입주자\t입주자 연락처\n1107\t홍길동\t010-1234-5678\t서울시 ○○구 ○○로 1\t김철수\t010-2222-3333"}
        onChange={(e) => {
          setText(e.target.value);
          setExcluded(new Set());
        }}
      />
      {parsed.lines.length > 0 && (
        <>
          <p className="small">
            읽은 행 {parsed.lines.length}개{parsed.header ? " (제목 줄 인식)" : ""}{parsed.blank > 0 && ` · 빈 줄 ${parsed.blank}개 건너뜀`} · 반영할 행 <b>{chosen.length}개</b>
            {" "}(새 호실 {chosen.filter((l) => !l.exists && l.dupOf == null).length} · 갱신 {chosen.filter((l) => l.exists || l.dupOf != null).length})
          </p>
          <div className="cl-wrap" style={{ maxHeight: 360 }}>
            <table className="table cl-table">
              <thead>
                <tr>
                  <th></th><th>줄</th>
                  {(Object.keys(OWNER_FIELD_LABEL) as (keyof typeof OWNER_FIELD_LABEL)[]).map((k) => <th key={k}>{OWNER_FIELD_LABEL[k]}</th>)}
                  <th>확인</th>
                </tr>
              </thead>
              <tbody>
                {parsed.lines.map((l) => (
                  <tr key={l.line} style={{ opacity: ok(l) ? 1 : 0.5 }}>
                    <td><input type="checkbox" disabled={!!l.errors.length} checked={ok(l)} onChange={() => toggle(l.line)} /></td>
                    <td className="muted">{l.line}</td>
                    {(Object.keys(OWNER_FIELD_LABEL) as (keyof typeof OWNER_FIELD_LABEL)[]).map((k) => <td key={k} className={k === "address" ? "" : "nowrap"}>{l.row[k]}</td>)}
                    <td className="small">
                      {l.errors.map((e) => <div key={e} className="error">{e}</div>)}
                      {l.exists && <div>기존 호실 갱신</div>}
                      {l.dupOf != null && <div>{l.dupOf}번째 줄과 같은 호실 (뒤 줄이 덮어씀)</div>}
                      {l.warnings.map((w) => <div key={w} className="muted">{w}</div>)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="row">
            <button disabled={!chosen.length} onClick={apply}>{chosen.length}행 명부에 반영</button>
          </div>
        </>
      )}
    </section>
  );
}

function OwnerView() {
  const [roster, setRoster] = useState<Roster | null>(null);
  const [status, setStatus] = useState<SyncStatus>("loading");
  const [reload, setReload] = useState(0);
  const [bulk, setBulk] = useState(false);
  const [q, setQ] = useState("");
  const [msg, setMsg] = useState("");
  const skipSave = useRef(true);

  useEffect(() => {
    let alive = true;
    setStatus("loading");
    loadData<Roster>("roster").then(({ value, status }) => {
      if (!alive) return;
      setStatus(status);
      if (status !== "server") return setRoster(null);
      const r = normalizeRoster(value);
      skipSave.current = !!r;
      setRoster(r ?? seedRoster());
    });
    return () => {
      alive = false;
    };
  }, [reload]);

  useEffect(() => {
    if (!roster) return;
    if (skipSave.current) {
      skipSave.current = false;
      return;
    }
    queueSave("roster", roster, setStatus);
  }, [roster]);

  if (!roster)
    return (
      <div className="row">
        {status === "loading" ? <p className="muted">불러오는 중…</p> : <p className="warn">명부를 불러오지 못했습니다.</p>}
        <SyncBadge status={status} onRetry={() => setReload((n) => n + 1)} />
      </div>
    );

  const now = today();
  const tenantOf = (u: string) =>
    roster.residents.filter((r) => normUnit(r.unit) === normUnit(u) && isCurrent(r, now) && r.name).map((r) => r.name).join(", ");
  const s = q.trim().toLowerCase();
  const list = roster.owners
    .filter((o) => !s || [o.unit, o.name, o.phone, o.address, o.coOwners].join(" ").toLowerCase().includes(s))
    .sort(byUnit);
  const upd = (id: string, patch: Partial<OwnerEntry>) => setRoster({ ...roster, owners: roster.owners.map((o) => (o.id === id ? { ...o, ...patch } : o)) });

  async function fromMeeting() {
    const { value } = await loadData<Meeting>("meeting:current");
    const src = (value?.owners ?? []).filter((o) => o.unit && o.name);
    if (!src.length) return setMsg("총회 준비의 구분소유자 명부가 비어 있습니다.");
    const rows = src.map((o) => ({ unit: normUnit(o.unit), name: o.name, phone: o.phone ?? "", address: o.address ?? "", coOwners: o.coOwners ?? "", area: o.area ?? "", tenant: "", tenantPhone: "", note: "" }));
    const r = applyOwners(roster!.owners, roster!.residents, rows, { owner: emptyOwner, resident: (u) => emptyResident(u) });
    setRoster({ ...roster!, owners: r.owners });
    setMsg(`총회 준비 명부에서 ${r.added}곳 추가, ${r.updated}곳 갱신했습니다.`);
  }

  function exportXlsx() {
    const head = ["호실", "소유주", "연락처", "주소", "공유자", "전유면적(㎡)", "현재 입주자", "비고"];
    const grid = [head, ...list.map((o) => [o.unit, o.name, o.phone, o.address, o.coOwners, o.area, tenantOf(o.unit), o.note])];
    void saveXlsx(`소유주명부_${now}.xlsx`, [{ name: "소유주 명부", grid }]);
  }

  return (
    <>
      <div className="row toolbar no-print">
        <button onClick={() => setRoster({ ...roster, owners: [...roster.owners, emptyOwner()] })}>+ 소유주 추가</button>
        <button className="ghost" onClick={() => setBulk(!bulk)}>벌크 입력 (엑셀 붙여넣기)</button>
        <button className="ghost" onClick={fromMeeting}>총회 준비 명부에서 가져오기</button>
        <input placeholder="호실·이름·전화 검색" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="ghost" onClick={exportXlsx}>엑셀 저장</button>
        <button className="ghost" onClick={() => window.print()}>인쇄</button>
        <SyncBadge status={status} onRetry={() => setReload((n) => n + 1)} />
      </div>
      {msg && <p className="small" style={{ color: "#15803d" }}>{msg}</p>}
      {bulk && (
        <OwnerBulk
          roster={roster}
          onClose={() => setBulk(false)}
          onApply={(r, m) => {
            setRoster(r);
            setMsg(m);
            setBulk(false);
          }}
        />
      )}
      <div className="card cl-wrap" style={{ marginTop: 12 }}>
        <div className="cl-print-title">소유주 명부 ({now})</div>
        <table className="table cl-table cl-roster">
          <thead>
            <tr><th>호실</th><th>소유주</th><th>연락처</th><th>주소</th><th>공유자</th><th>전유면적(㎡)</th><th>현재 입주자</th><th>비고</th><th className="no-print"></th></tr>
          </thead>
          <tbody>
            {list.length === 0 && (
              <tr><td colSpan={9} className="muted">소유주 명부가 비어 있습니다. ‘벌크 입력’으로 엑셀에서 붙여넣거나 ‘총회 준비 명부에서 가져오기’를 누르세요.</td></tr>
            )}
            {list.map((o) => (
              <tr key={o.id}>
                <td><input className="unit" value={o.unit} onChange={(e) => upd(o.id, { unit: e.target.value })} onBlur={() => upd(o.id, { unit: normUnit(o.unit) })} /></td>
                <td><input className="name" value={o.name} onChange={(e) => upd(o.id, { name: e.target.value })} /></td>
                <td><input className="phone" value={o.phone} onChange={(e) => upd(o.id, { phone: e.target.value })} onBlur={() => upd(o.id, { phone: o.phone && fmtPhone(o.phone) })} /></td>
                <td><input style={{ minWidth: 220 }} value={o.address} onChange={(e) => upd(o.id, { address: e.target.value })} /></td>
                <td><input className="name" value={o.coOwners} onChange={(e) => upd(o.id, { coOwners: e.target.value })} /></td>
                <td><input className="unit" value={o.area} onChange={(e) => upd(o.id, { area: e.target.value })} /></td>
                <td className="small">{tenantOf(o.unit)}</td>
                <td><input value={o.note} onChange={(e) => upd(o.id, { note: e.target.value })} /></td>
                <td className="no-print">
                  <button className="ghost small danger" onClick={() => confirm(`${o.unit}호 ${o.name} 줄을 지울까요?`) && setRoster({ ...roster, owners: roster.owners.filter((x) => x.id !== o.id) })}>삭제</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="muted small no-print">{roster.owners.length}개 호실 · 사건 카드의 ‘명부에서 불러오기’는 이 명부를 먼저 보고, 없으면 총회 준비 명부를 봅니다. 입주자는 ‘세대 명부·할인’ 탭에서 관리합니다.</p>
      </div>
    </>
  );
}
