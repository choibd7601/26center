"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "./collection.css";
import { loadData, loadList, queueSave, type SyncStatus } from "@/lib/store";
import SyncBadge from "@/components/SyncBadge";
import type { Meeting } from "@/lib/meeting";
import {
  FIELDS,
  LEDGERS,
  LEDGER_TITLE,
  STAGE_LABEL,
  alertsOf,
  byUnit,
  emptyResident,
  emptyRow,
  inLedger,
  isCurrent,
  ledgerGrid,
  makeId,
  maskPhone,
  money,
  newCase,
  normalizeCase,
  normalizeRoster,
  num,
  parseRosterPaste,
  remaining,
  rosterAlerts,
  seedRoster,
  today,
  won,
  type Case,
  type Field,
  type LedgerKey,
  type Resident,
  type Roster,
  type Row,
  type Stage,
} from "@/lib/collection";

const keyOf = (id: string) => `cases:${id}`;
type View = "dash" | LedgerKey | "all" | "roster";
const VIEW_LABEL: Record<View, string> = {
  dash: "현황판",
  cutoff: "전기차단",
  certified: "내용증명",
  order: "지급명령",
  auction: "경매",
  all: "전체 사건",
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
        : view === "roster"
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

      {view === "roster" ? (
        <RosterView />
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
  const [fillMsg, setFillMsg] = useState("");
  const skipSave = useRef(true);
  const initRef = useRef(init);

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
    loadData<Roster>("roster").then(({ value }) => alive && setResidents(normalizeRoster(value)?.residents ?? []));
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

  function fillFromRoster() {
    const u = c!.unit.trim().replace(/호$/, "");
    if (!u) return setFillMsg("호실을 먼저 입력하세요.");
    const o = owners.find((x) => x.unit.replace(/호$/, "").trim() === u);
    const r = residents.filter((x) => x.unit.replace(/호$/, "").trim() === u && isCurrent(x)).at(-1);
    if (!o && !r) return setFillMsg(`${u}호는 구분소유자 명부와 세대 명부에 없습니다.`);
    setC({
      ...c!,
      unit: u,
      owner: o?.name || c!.owner,
      ownerPhone: o?.phone || c!.ownerPhone,
      address: o?.address || c!.address,
      tenant: r?.name || c!.tenant,
      tenantPhone: r?.phone || c!.tenantPhone,
    });
    setFillMsg([o && "소유주(총회 준비 명부)", r && "입주자(세대 명부)"].filter(Boolean).join(", ") + "를 채웠습니다.");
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
        <button className="ghost" onClick={() => window.print()}>사건 인쇄</button>
      </div>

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
          <F label="호실"><input value={c.unit} onChange={(e) => set({ unit: e.target.value })} placeholder="예: 1107" /></F>
          <div className="f" style={{ justifyContent: "flex-end" }}>
            <button className="ghost no-print" onClick={fillFromRoster}>명부에서 불러오기</button>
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
          <F label="변호사 의견·진행 메모" wide><textarea value={c.lawyerNote} onChange={(e) => set({ lawyerNote: e.target.value })} /></F>
          <F label="내부 메모 (변호사 공유 제외)" wide><textarea value={c.memo} onChange={(e) => set({ memo: e.target.value })} /></F>
        </div>
      </div>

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
