"use client";

// 소유주 명부·세대 명부(입주자): 미납 법적조치 메뉴와 메인 메뉴의 '소유주 명부'·'입주자 카드'가 같이 쓴다 (저장 키 roster)
import { useEffect, useMemo, useRef, useState } from "react";
import "@/app/collection/collection.css";
import { loadData, queueSave, type SyncStatus } from "@/lib/store";
import SyncBadge from "@/components/SyncBadge";
import type { Meeting } from "@/lib/meeting";
import { readXlsx, rowsToTsv, saveXlsx } from "@/lib/xlsx";
import { OWNER_FIELD_LABEL, applyOwners, fmtPhone, parseOwners, type OwnerLine } from "@/lib/ownerPaste";
import {
  byUnit,
  emptyOwner,
  emptyResident,
  isCurrent,
  money,
  normUnit,
  normalizeRoster,
  num,
  parseRosterPaste,
  seedRoster,
  today,
  won,
  type OwnerEntry,
  type Resident,
  type Roster,
} from "@/lib/collection";

/* ================= 세대 명부 ================= */

export function RosterView() {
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

/* ================= 소유주 명부 ================= */

function OwnerBulk({ roster, onApply, onClose }: { roster: Roster; onApply: (r: Roster, msg: string) => void; onClose: () => void }) {
  const [text, setText] = useState("");
  const [fileMsg, setFileMsg] = useState("");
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
      <div className="row">
        <label className="small" style={{ margin: 0 }}>
          엑셀 파일로 불러오기{" "}
          <input
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              try {
                const sheets = await readXlsx(f);
                // 제목 줄을 알아보는 시트 중 행이 가장 많은 것
                const best = sheets
                  .map((sh) => ({ sh, n: parseOwners(rowsToTsv(sh.rows), []) }))
                  .sort((a, b) => Number(!!b.n.header) - Number(!!a.n.header) || b.n.lines.length - a.n.lines.length)[0];
                setFileMsg(best ? `${f.name} · ${best.sh.name} 시트를 읽었습니다. 주민등록번호·순번·등록일 같은 열은 읽지 않습니다.` : "");
                setText(best ? rowsToTsv(best.sh.rows) : "");
                setExcluded(new Set());
              } catch {
                setFileMsg("엑셀 파일을 읽지 못했습니다.");
              }
              e.target.value = "";
            }}
          />
        </label>
        {fileMsg && <span className="small muted">{fileMsg}</span>}
      </div>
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

export function OwnerView() {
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


/* ================= 입주자 카드 ================= */

function useRoster() {
  const [roster, setRoster] = useState<Roster | null>(null);
  const [status, setStatus] = useState<SyncStatus>("loading");
  const [reload, setReload] = useState(0);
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
  return { roster, setRoster, status, retry: () => setReload((n) => n + 1) };
}

/** 입주자 카드: 지금 사는 세대를 호실별 카드로 보고 바로 고친다. 할인 기간·증빙은 표 편집에서. */
export function ResidentCards() {
  const { roster, setRoster, status, retry } = useRoster();
  const [filter, setFilter] = useState<"current" | "discount" | "gone" | "all">("current");
  const [q, setQ] = useState("");
  const [paste, setPaste] = useState<string | null>(null);

  if (!roster)
    return (
      <div className="row">
        {status === "loading" ? <p className="muted">불러오는 중…</p> : <p className="warn">입주자 정보를 불러오지 못했습니다.</p>}
        <SyncBadge status={status} onRetry={retry} />
      </div>
    );

  const now = today();
  const ownerOf = (u: string) => roster.owners.find((o) => normUnit(o.unit) === normUnit(u));
  const s = q.trim().toLowerCase();
  const list = roster.residents
    .filter((r) => (filter === "all" ? true : filter === "current" ? isCurrent(r, now) : filter === "gone" ? !isCurrent(r, now) : !!r.discount && isCurrent(r, now)))
    .filter((r) => !s || [r.unit, r.name, r.phone, ownerOf(r.unit)?.name ?? ""].join(" ").toLowerCase().includes(s))
    .sort(byUnit);
  const upd = (id: string, patch: Partial<Resident>) =>
    setRoster({ ...roster, residents: roster.residents.map((r) => (r.id === id ? { ...r, ...patch } : r)) });
  const current = roster.residents.filter((r) => isCurrent(r, now));

  return (
    <>
      <div className="row toolbar no-print">
        <button onClick={() => setRoster({ ...roster, residents: [emptyResident(), ...roster.residents] })}>+ 입주자 추가</button>
        <button className="ghost" onClick={() => setPaste(paste == null ? "" : null)}>벌크 입력 (엑셀 붙여넣기)</button>
        <select className="cl-in" style={{ width: "auto" }} value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
          <option value="current">현재 거주 ({current.length})</option>
          <option value="discount">할인 세대</option>
          <option value="gone">전출</option>
          <option value="all">전체</option>
        </select>
        <input placeholder="호실·이름·전화 검색" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="ghost" onClick={() => window.print()}>인쇄</button>
        <SyncBadge status={status} onRetry={retry} />
      </div>
      {paste != null && (
        <div className="card no-print" style={{ marginTop: 12 }}>
          <p className="small" style={{ marginTop: 0 }}>엑셀에서 <b>호실 | 이름 | 연락처 | 전입일 | 전출일 | 할인 종류</b> 순서로 복사해 붙여넣으세요. 첫 줄이 제목이면 건너뜁니다.</p>
          <textarea className="cl-paste" value={paste} onChange={(e) => setPaste(e.target.value)} />
          <div className="row">
            <button
              disabled={!parseRosterPaste(paste).filter((r) => r.unit).length}
              onClick={() => {
                const add = parseRosterPaste(paste).filter((r) => r.unit);
                setRoster({ ...roster, residents: [...roster.residents, ...add] });
                setPaste(null);
              }}
            >
              {parseRosterPaste(paste).filter((r) => r.unit).length}명 추가
            </button>
            <button className="ghost" onClick={() => setPaste(null)}>닫기</button>
          </div>
        </div>
      )}
      <div className="cl-print-title">입주자 카드 ({now})</div>
      {list.length === 0 && <p className="card muted">해당하는 입주자가 없습니다. ‘+ 입주자 추가’나 ‘벌크 입력’으로 넣으세요.</p>}
      <div className="rc-cards">
        {list.map((r) => {
          const o = ownerOf(r.unit);
          const gone = !isCurrent(r, now);
          return (
            <div key={r.id} className={`rc-card ${gone ? "gone" : ""} ${r.discount ? "disc" : ""}`}>
              <div className="rc-head">
                <input className="rc-unit" value={r.unit} placeholder="호실" onChange={(e) => upd(r.id, { unit: e.target.value })} onBlur={() => upd(r.id, { unit: normUnit(r.unit) })} />
                <span className="rc-suffix">호</span>
                {r.discount && <span className="rc-badge">{r.discount}</span>}
                {gone && <span className="rc-badge gone">전출</span>}
              </div>
              <label className="rc-f"><span>입주자</span><input value={r.name} onChange={(e) => upd(r.id, { name: e.target.value })} /></label>
              <label className="rc-f"><span>연락처</span><input value={r.phone} onChange={(e) => upd(r.id, { phone: e.target.value })} onBlur={() => upd(r.id, { phone: r.phone && fmtPhone(r.phone) })} /></label>
              <label className="rc-f"><span>전입일</span><input type="date" value={r.moveIn} onChange={(e) => upd(r.id, { moveIn: e.target.value })} /></label>
              <label className="rc-f">
                <span>전출일</span>
                <input
                  type="date"
                  value={r.moveOut}
                  onChange={(e) => {
                    const mo = e.target.value;
                    upd(r.id, { moveOut: mo, ...(r.discount && mo && (!r.discountTo || r.discountTo > mo.slice(0, 7)) ? { discountTo: mo.slice(0, 7) } : {}) });
                  }}
                />
              </label>
              <label className="rc-f">
                <span>할인</span>
                <select value={r.discount} onChange={(e) => upd(r.id, { discount: e.target.value })}>
                  <option value="">없음</option>
                  {roster.discountTypes.map((t) => <option key={t}>{t}</option>)}
                  {r.discount && !roster.discountTypes.includes(r.discount) && <option>{r.discount}</option>}
                </select>
              </label>
              <label className="rc-f"><span>비고</span><input value={r.note} onChange={(e) => upd(r.id, { note: e.target.value })} /></label>
              <div className="rc-owner small muted">소유주 {o?.name ? `${o.name}${o.phone ? ` · ${o.phone}` : ""}` : "(소유주 명부에 없음)"}</div>
              <div className="row no-print" style={{ margin: "6px 0 0", justifyContent: "flex-end" }}>
                <button
                  className="ghost small danger"
                  onClick={() => confirm(`${r.unit}호 ${r.name} 카드를 지울까요? (이사 간 세대는 지우지 말고 전출일을 넣으세요)`) && setRoster({ ...roster, residents: roster.residents.filter((x) => x.id !== r.id) })}
                >
                  삭제
                </button>
              </div>
            </div>
          );
        })}
      </div>
      <p className="muted small no-print">같은 호실에 새 입주자가 오면 기존 카드에 전출일을 넣고 새 카드를 만드세요. 할인 기간·증빙 확인일·월 할인액은 ‘표로 편집’에서 고칩니다.</p>
    </>
  );
}
