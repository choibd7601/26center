"use client";

// 전기차단 현황표 엑셀(호실 × 월, 차단한 달에 O)을 읽어 전기차단 사건으로 한꺼번에 등록한다.
// 반영 전에 새로 만들 사건·기존 사건에 덧붙일 내용을 표로 보여 주고, 체크한 줄만 저장한다.
import { useMemo, useState } from "react";
import { loadData, saveData } from "@/lib/store";
import { readXlsx } from "@/lib/xlsx";
import { monthsText, parseCutoffSheet, type CutoffParse } from "@/lib/cutoffImport";
import { emptyRow, isCurrent, makeId, newCase, normUnit, normalizeCase, today, type Case, type Roster } from "@/lib/collection";

type Plan = {
  unit: string;
  months: number[];
  text: string; // 예: 2026년 1월 차단 (전기차단세대표)
  owner: string;
  tenant: string;
  existing: Case | null;
  done: boolean; // 이미 같은 내용이 들어가 있음
};

export default function CutoffImport({ cases, roster, who, onClose, onDone }: { cases: Case[]; roster: Roster | null; who: string; onClose: () => void; onDone: (msg: string) => void }) {
  const [parsed, setParsed] = useState<(CutoffParse & { file: string }) | null>(null);
  const [err, setErr] = useState("");
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string>("");

  async function open(f: File | undefined) {
    if (!f) return;
    setErr("");
    setExcluded(new Set());
    try {
      const sheets = await readXlsx(f);
      const best = sheets.map((s) => parseCutoffSheet(s.name, s.rows, Number(today().slice(0, 4)))).sort((a, b) => b.items.length - a.items.length)[0];
      if (!best || !best.items.length) {
        setParsed(null);
        return setErr("차단 표시(O)가 있는 호실을 찾지 못했습니다. 첫 열이 호실, 제목 줄이 01월~12월인 표인지 확인하세요.");
      }
      setParsed({ ...best, file: f.name });
    } catch {
      setErr("엑셀 파일을 읽지 못했습니다.");
    }
  }

  const plans: Plan[] = useMemo(() => {
    if (!parsed) return [];
    return parsed.items.map((it) => {
      const text = `${monthsText(parsed.year, it.months)} 차단 (전기차단세대표)`;
      const existing = cases.find((c) => normUnit(c.unit) === it.unit && !c.deleted && c.stage !== "closed") ?? null;
      const o = roster?.owners.find((x) => normUnit(x.unit) === it.unit && x.name);
      const r = roster?.residents.filter((x) => normUnit(x.unit) === it.unit && isCurrent(x) && x.name).at(-1);
      const done = !!existing && (existing.cutoff?.note ?? "").includes(monthsText(parsed.year, it.months));
      return { unit: it.unit, months: it.months, text, owner: existing?.owner || o?.name || "", tenant: existing?.tenant || r?.name || "", existing, done };
    });
  }, [parsed, cases, roster]);

  const chosen = plans.filter((p) => !p.done && !excluded.has(p.unit));
  const toggle = (u: string) => {
    const s = new Set(excluded);
    if (s.has(u)) s.delete(u);
    else s.add(u);
    setExcluded(s);
  };

  async function apply() {
    let created = 0;
    let updated = 0;
    const failed: string[] = [];
    const at = new Date().toISOString();
    for (const [i, p] of chosen.entries()) {
      setBusy(`${i + 1} / ${chosen.length} 저장 중… (${p.unit}호)`);
      const id = p.existing?.id ?? makeId();
      const key = `cases:${id}`;
      const got = await loadData<Case>(key);
      if (got.status !== "server") {
        failed.push(p.unit);
        continue;
      }
      let c: Case;
      if (p.existing) {
        const cur = normalizeCase(got.value, id);
        if (!cur) {
          failed.push(p.unit);
          continue;
        }
        const row = cur.cutoff ?? emptyRow("cutoff");
        c = {
          ...cur,
          cutoff: { ...row, note: [row.note, p.text].filter(Boolean).join(" / ") },
          history: [...cur.history, { at, who, text: `전기차단세대표 엑셀 반영: ${p.text}` }],
        };
        updated += 1;
      } else {
        if (got.value != null) {
          failed.push(p.unit);
          continue;
        }
        c = newCase(id);
        const o = roster?.owners.find((x) => normUnit(x.unit) === p.unit && x.name);
        const r = roster?.residents.filter((x) => normUnit(x.unit) === p.unit && isCurrent(x) && x.name).at(-1);
        c.unit = p.unit;
        c.owner = o?.name ?? "";
        c.ownerPhone = o?.phone ?? "";
        c.address = o?.address ?? "";
        c.tenant = r?.name ?? "";
        c.tenantPhone = r?.phone ?? "";
        c.cutoff = { ...emptyRow("cutoff"), note: p.text };
        c.history = [{ at, who, text: `전기차단세대표 엑셀에서 등록: ${p.text}` }];
        created += 1;
      }
      const s = await saveData(key, c);
      if (s !== "server") {
        failed.push(p.unit);
        if (p.existing) updated -= 1;
        else created -= 1;
      }
    }
    setBusy("");
    onDone(
      `전기차단 사건 ${created}건 새로 등록, ${updated}건 기존 사건에 차단월 추가했습니다.` +
        (failed.length ? ` 저장 실패: ${failed.join(", ")}호 (다시 불러오기 후 재시도하세요)` : ""),
    );
  }

  return (
    <section className="card no-print" style={{ marginTop: 12 }}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h2 style={{ margin: 0 }}>전기차단 엑셀 불러오기</h2>
        <button className="ghost small" onClick={onClose} disabled={!!busy}>닫기</button>
      </div>
      <p className="muted small">
        첫 열에 호실, 제목 줄에 <b>01월~12월</b>이 있고 차단한 달에 <b>O</b>가 표시된 현황표를 읽습니다. 새 호실은 전기차단 사건으로 등록하고(소유주·입주자는 명부에서 채움),
        진행 중인 사건이 이미 있는 호실은 전기차단 비고에 차단월만 덧붙입니다. 엑셀에 날짜가 없어 <b>차단일 칸은 비워 둡니다</b>.
      </p>
      <input type="file" accept=".xlsx,.xls,.csv" onChange={(e) => void open(e.target.files?.[0])} disabled={!!busy} />
      {err && <p className="error">{err}</p>}
      {parsed && (
        <>
          <p className="small">
            {parsed.file} · {parsed.year}년 · 읽은 호실 {parsed.unitsRead}개 중 차단 표시 <b>{plans.length}개</b> → 반영할 줄 <b>{chosen.length}개</b> (새 사건{" "}
            {chosen.filter((p) => !p.existing).length} · 기존 사건에 추가 {chosen.filter((p) => p.existing).length}
            {plans.some((p) => p.done) && ` · 이미 반영됨 ${plans.filter((p) => p.done).length}`})
          </p>
          <div className="cl-wrap" style={{ maxHeight: 360 }}>
            <table className="table cl-table">
              <thead>
                <tr><th></th><th>호실</th><th>차단월</th><th>소유주</th><th>입주자</th><th>처리</th></tr>
              </thead>
              <tbody>
                {plans.map((p) => {
                  const on = !p.done && !excluded.has(p.unit);
                  return (
                    <tr key={p.unit} style={{ opacity: on ? 1 : 0.5 }}>
                      <td><input type="checkbox" disabled={p.done || !!busy} checked={on} onChange={() => toggle(p.unit)} /></td>
                      <td className="nowrap">{p.unit}</td>
                      <td className="nowrap">{p.months.map((m) => `${m}월`).join("·")}</td>
                      <td>{p.owner || <span className="muted">명부에 없음</span>}</td>
                      <td>{p.tenant}</td>
                      <td className="small">{p.done ? "이미 반영됨" : p.existing ? "기존 사건 비고에 추가" : "새 사건 등록"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="row">
            <button disabled={!chosen.length || !!busy} onClick={() => void apply()}>{chosen.length}건 반영</button>
            {busy && <span className="small muted">{busy}</span>}
          </div>
        </>
      )}
    </section>
  );
}

