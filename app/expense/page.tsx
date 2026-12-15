"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fmt, parseAmount } from "@/lib/bills";
import { loadBackups, loadData, queueSave, type Backup, type SyncStatus } from "@/lib/store";
import SyncBadge from "@/components/SyncBadge";
import { importSheetFile, type Imported } from "@/lib/importSheet";
import BulkPaste from "@/components/BulkPaste";
import type { BulkRow } from "@/lib/bulkPaste";

type Row = { date: string; vendor: string; desc: string; amount: string; note: string; category: string };
// checked: 관리비부과항목별 합계에서 고지서에 옮겨 적은 항목 (단순 확인용)
type Sheet = { periodStart: string; periodEnd: string; carryOver: string; rows: Row[]; checked?: string[] };

const CATEGORIES = [
  "지급수수료",
  "전기요금",
  "한전전기요금",
  "수도요금",
  "소모품비",
  "직원급여",
  "직원보험료",
  "복리후생비",
  "감가상각비",
];

const emptyRow = (): Row => ({ date: "", vendor: "", desc: "", amount: "", note: "", category: "" });

function monthKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
function lastDay(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  return new Date(y, m, 0).getDate();
}
function newSheet(ym: string): Sheet {
  const [, m] = ym.split("-").map(Number);
  return {
    periodStart: `${m}/1`,
    periodEnd: `${m}/${lastDay(ym)}`,
    carryOver: "",
    rows: Array.from({ length: 20 }, emptyRow),
  };
}
const SOURCE_LABEL: Record<string, string> = {
  auto: "자동 보관",
  browser: "브라우저에 남은 사본",
  conflict: "저장 충돌로 보관",
  restore: "되돌리기 전",
};
const sheetKey = (ym: string) => `expense:${ym}`;
function normalize(sh: Sheet | null): Sheet | null {
  if (!sh) return null;
  return { ...sh, rows: sh.rows.map((r) => ({ ...emptyRow(), ...r })) };
}
function prevMonth(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  return monthKey(new Date(y, m - 2, 1));
}

export default function ExpensePage() {
  const [ym, setYm] = useState("");
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [status, setStatus] = useState<SyncStatus>("loading");
  const [loadedYm, setLoadedYm] = useState("");
  const [reload, setReload] = useState(0);
  const skipSave = useRef(true);
  const pendingImport = useRef<Imported | null>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const retry = useCallback(() => setReload((n) => n + 1), []);
  const [cats, setCats] = useState<string[]>(CATEGORIES);
  const [showCats, setShowCats] = useState(false);
  const [newCat, setNewCat] = useState("");
  const [showBulk, setShowBulk] = useState(false);

  const [loadFail, setLoadFail] = useState<SyncStatus | null>(null);
  const [notice, setNotice] = useState("");
  const [backups, setBackups] = useState<Backup<Sheet>[] | null>(null);
  const [showBackups, setShowBackups] = useState(false);

  useEffect(() => {
    loadData<string[]>("categories").then(({ value }) => value && setCats(value));
  }, [reload]);
  const saveCats = (next: string[]) => {
    setCats(next);
    queueSave("categories", next, setStatus, 0);
  };
  const addCat = () => {
    const c = newCat.trim();
    if (!c) return;
    if (!cats.includes(c)) saveCats([...cats, c]);
    setNewCat("");
  };

  useEffect(() => {
    const k = monthKey();
    setYm(k);
  }, []);

  // 달이 바뀌면 서버에서 불러오기. 실패하면 편집 화면을 열지 않는다(빈 화면이 서버 내용을 덮어쓰지 않게).
  useEffect(() => {
    if (!ym) return;
    let alive = true;
    setStatus("loading");
    setLoadedYm("");
    setShowBackups(false);
    loadData<Sheet>(sheetKey(ym)).then(({ value, status, recovered }) => {
      if (!alive) return;
      if (status !== "server") {
        setSheet(null);
        setLoadFail(status);
        setStatus(status);
        return;
      }
      setLoadFail(null);
      skipSave.current = true;
      const loadedSheet = normalize(value) ?? newSheet(ym);
      setSheet(loadedSheet);
      setLoadedYm(ym);
      setStatus(status);
      const imp = pendingImport.current;
      if (imp && imp.ym === ym) {
        pendingImport.current = null;
        applyImport(imp, loadedSheet);
        return;
      }
      setNotice(
        recovered
          ? "이 브라우저에 남아 있던 예전 내용을 찾아 '이전 버전'에 보관했습니다. 필요하면 [이전 버전]에서 되돌리세요."
          : "",
      );
    });
    return () => {
      alive = false;
    };
  }, [ym, reload]);

  // 고칠 때마다 0.8초 뒤 서버에 저장
  useEffect(() => {
    if (!sheet || !ym || loadedYm !== ym) return;
    if (skipSave.current) {
      skipSave.current = false;
      return;
    }
    queueSave(sheetKey(ym), sheet, setStatus);
  }, [sheet, ym, loadedYm]);

  async function openBackups() {
    setShowBackups(true);
    setBackups(null);
    setBackups((await loadBackups<Sheet>(sheetKey(ym))) ?? []);
  }
  function restore(b: Backup<Sheet>) {
    const sh = normalize(b.value);
    if (!sh) return;
    if (!confirm(`${new Date(b.at).toLocaleString("ko-KR")} 버전으로 되돌릴까요? 지금 내용은 이전 버전 목록에 보관됩니다.`)) return;
    skipSave.current = true;
    setSheet(sh);
    queueSave(sheetKey(ym), sh, setStatus, 0, "restore");
    setShowBackups(false);
  }

  const totals = useMemo(() => {
    if (!sheet) return { sum: 0, byCat: [] as [string, number, number][] };
    const map = new Map<string, number>();
    const cnt = new Map<string, number>();
    let sum = 0;
    for (const r of sheet.rows) {
      const n = parseAmount(r.amount);
      if (n == null) continue;
      sum += n;
      const c = r.category.trim() || "(미분류)";
      map.set(c, (map.get(c) ?? 0) + n);
      cnt.set(c, (cnt.get(c) ?? 0) + 1);
    }
    const order = (c: string) => (cats.indexOf(c) === -1 ? 999 : cats.indexOf(c));
    const byCat = [...map.entries()]
      .sort((a, b) => order(a[0]) - order(b[0]) || a[0].localeCompare(b[0], "ko"))
      .map(([c, n]) => [c, n, cnt.get(c) ?? 0] as [string, number, number]);
    return { sum, byCat };
  }, [sheet, cats]);

  if (!sheet)
    return (
      <>
        <div className="row no-print toolbar">
          <label>월 선택</label>
          <input type="month" value={ym} onChange={(e) => e.target.value && setYm(e.target.value)} />
        </div>
        {loadFail ? (
          <section className="card">
            <p className="error">서버에서 경비내역서를 불러오지 못했습니다. 저장된 내용을 지키기 위해 편집 화면을 열지 않았습니다.</p>
            <SyncBadge status={loadFail} onRetry={retry} />{" "}
            <button onClick={retry}>다시 불러오기</button>
          </section>
        ) : (
          <p className="muted">불러오는 중…</p>
        )}
      </>
    );
  const [y, m] = ym.split("-").map(Number);
  const title = `${y}년 ${m}월`;

  const update = (patch: Partial<Sheet>) => setSheet({ ...sheet, ...patch });
  const updateRow = (i: number, patch: Partial<Row>) => {
    const rows = sheet.rows.map((r, j) => (j === i ? { ...r, ...patch } : r));
    if (i === rows.length - 1) rows.push(emptyRow());
    update({ rows });
  };

  const insertRowAfter = (i: number) => {
    const rows = [...sheet.rows];
    rows.splice(i + 1, 0, emptyRow());
    update({ rows });
  };

  function applyImport(imp: Imported, base: Sheet) {
    const next: Sheet = {
      periodStart: imp.periodStart ?? base.periodStart,
      periodEnd: imp.periodEnd ?? base.periodEnd,
      carryOver: imp.carryOver,
      rows: [...imp.rows.map((r) => ({ ...emptyRow(), ...r })), ...Array.from({ length: 5 }, emptyRow)],
    };
    skipSave.current = true;
    setSheet(next);
    queueSave(sheetKey(imp.ym ?? ym), next, setStatus, 0, "restore");
    setNotice(`엑셀 파일에서 ${imp.rows.length}행을 불러와 저장했습니다. 불러오기 전 내용은 [이전 버전]에 보관되어 있습니다.`);
  }

  async function onImportFile(file: File) {
    let imp: Imported;
    try {
      imp = await importSheetFile(file);
    } catch (e) {
      alert(`파일을 읽지 못했습니다: ${(e as Error).message}`);
      return;
    }
    const sum = imp.rows.reduce((x, r) => x + (parseAmount(r.amount) ?? 0), 0);
    const target = imp.ym ?? ym;
    const [ty, tm] = target.split("-").map(Number);
    const check =
      imp.fileTotal != null && imp.fileTotal !== sum ? `\n※ 파일의 합계(${fmt(imp.fileTotal)})와 읽은 합계가 다릅니다.` : "";
    const msg =
      `${ty}년 ${tm}월 경비내역서로 ${imp.rows.length}행, 합계 ${fmt(sum)}원을 불러옵니다.${check}\n` +
      `지금 그 달에 있는 내용은 바뀌고, 바뀌기 전 내용은 [이전 버전]에 보관됩니다. 계속할까요?`;
    if (!confirm(msg)) return;
    if (target !== ym) {
      pendingImport.current = { ...imp, ym: target };
      setYm(target);
    } else applyImport({ ...imp, ym: target }, sheet!);
  }

  function applyBulk(added: BulkRow[], newCats: string[]) {
    const isFilled = (r: Row) => r.desc || r.amount || r.vendor || r.date || r.note || r.category;
    let last = sheet!.rows.length - 1;
    while (last >= 0 && !isFilled(sheet!.rows[last])) last--;
    const next: Sheet = {
      ...sheet!,
      rows: [...sheet!.rows.slice(0, last + 1), ...added.map((r) => ({ ...emptyRow(), ...r })), ...Array.from({ length: 5 }, emptyRow)],
    };
    if (newCats.length) saveCats([...cats, ...newCats.filter((c) => !cats.includes(c))]);
    skipSave.current = true;
    setSheet(next);
    queueSave(sheetKey(ym), next, setStatus, 0, "restore");
    setShowBulk(false);
    const sum = added.reduce((x, r) => x + (parseAmount(r.amount) ?? 0), 0);
    setNotice(`벌크 입력으로 ${added.length}행, 합계 ${fmt(sum)}원을 추가해 저장했습니다. 추가 전 내용은 [이전 버전]에 보관되어 있습니다.`);
  }

  async function copyPrev() {
    const prev = normalize((await loadData<Sheet>(sheetKey(prevMonth(ym)))).value);
    if (!prev) {
      alert("지난달 경비내역서가 없습니다.");
      return;
    }
    if (!confirm("지난달 항목(내용·비고·부과항목)을 가져옵니다. 금액은 비워둡니다. 계속할까요?")) return;
    const rows = prev.rows.filter((r) => r.desc || r.category).map((r) => ({ ...r, amount: "", date: "" }));
    update({ rows: [...rows, ...Array.from({ length: 5 }, emptyRow)] });
  }

  function downloadCsv() {
    const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
    const lines = [
      [`${title} 경비내역서 [${sheet!.periodStart}~${sheet!.periodEnd}]`],
      ["일자", "사용처", "내용", "총금액", "비고", "관리비부과항목"],
      ["", "", "전일(전월) 이월금액", String(parseAmount(sheet!.carryOver) ?? ""), "", ""],
      ...sheet!.rows
        .filter((r) => r.desc || r.amount || r.vendor)
        .map((r) => [r.date, r.vendor, r.desc, String(parseAmount(r.amount) ?? ""), r.note, r.category]),
      ["", "", "합계", String(totals.sum), "", ""],
      [],
      ["관리비부과항목", "건수", "금액"],
      ...totals.byCat.map(([c, n, k]) => [c, String(k), String(n)]),
      ["합계", "", String(totals.sum)],
    ];
    const csv = "﻿" + lines.map((l) => l.map(esc).join(",")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = `경비내역서_${ym}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <>
      <div className="row no-print toolbar">
        <label>월 선택</label>
        <input type="month" value={ym} onChange={(e) => e.target.value && setYm(e.target.value)} />
        <button className="ghost" onClick={copyPrev}>
          지난달 항목 가져오기
        </button>
        <button className="ghost" onClick={() => update({ rows: [...sheet.rows, ...Array.from({ length: 5 }, emptyRow)] })}>
          행 5개 추가
        </button>
        <button
          className="ghost"
          onClick={() => {
            const filled = sheet.rows.filter((r) => r.desc || r.amount || r.vendor || r.date);
            const empty = sheet.rows.filter((r) => !(r.desc || r.amount || r.vendor || r.date));
            filled.sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999"));
            update({ rows: [...filled, ...empty] });
          }}
        >
          일자순 정렬
        </button>
        <button className="ghost" onClick={() => setShowBulk(!showBulk)}>
          벌크 입력
        </button>
        <button className="ghost" onClick={() => setShowCats(!showCats)}>
          부과항목 관리
        </button>
        <button onClick={downloadCsv}>엑셀(CSV) 저장</button>
        <button className="ghost" onClick={() => importRef.current?.click()}>
          엑셀 불러오기
        </button>
        <input
          ref={importRef}
          type="file"
          hidden
          accept=".csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void onImportFile(f);
            e.target.value = "";
          }}
        />
        <button onClick={() => window.print()}>인쇄</button>
        <button
          className="ghost danger"
          onClick={() => confirm(`${title} 내역을 모두 지울까요?`) && setSheet(newSheet(ym))}
        >
          초기화
        </button>
        <button className="ghost" onClick={openBackups}>
          이전 버전
        </button>
        <SyncBadge status={status} onRetry={retry} />
      </div>

      {notice && <p className="warn no-print">{notice}</p>}
      {showBulk && (
        <BulkPaste ym={ym} existing={sheet.rows} categories={cats} onApply={applyBulk} onClose={() => setShowBulk(false)} />
      )}
      {showBackups && (
        <section className="card no-print backups">
          <div className="row">
            <h2 style={{ margin: 0 }}>{title} 이전 버전</h2>
            <button className="ghost small" onClick={() => setShowBackups(false)}>
              닫기
            </button>
          </div>
          <p className="muted small">
            수정하는 동안 10분마다, 그리고 되돌리기·충돌·브라우저 사본 발견 때 자동으로 보관됩니다 (최근 200개).
          </p>
          {backups == null ? (
            <p className="muted">불러오는 중…</p>
          ) : backups.length === 0 ? (
            <p className="muted">보관된 이전 버전이 없습니다.</p>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>보관 시각</th>
                  <th>종류</th>
                  <th className="right">입력 행</th>
                  <th className="right">합계</th>
                  <th>첫 항목</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {backups.map((b, i) => {
                  const sh = normalize(b.value);
                  const filled = sh?.rows.filter((r) => r.desc || r.amount || r.vendor) ?? [];
                  const sum = filled.reduce((x, r) => x + (parseAmount(r.amount) ?? 0), 0);
                  return (
                    <tr key={i}>
                      <td>{b.at ? new Date(b.at).toLocaleString("ko-KR") : "-"}</td>
                      <td>{SOURCE_LABEL[b.source] ?? b.source}</td>
                      <td className="right">{filled.length}</td>
                      <td className="right">{fmt(sum)}</td>
                      <td className="muted small">{filled[0]?.desc || filled[0]?.vendor || "-"}</td>
                      <td>
                        <button className="small" onClick={() => restore(b)} disabled={!sh}>
                          되돌리기
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>
      )}
      {showCats && (
        <section className="card no-print cat-panel">
          <h2>관리비부과항목 목록</h2>
          <div className="chips">
            {cats.map((c, i) => (
              <span className="chip" key={c}>
                <button
                  className="ghost small"
                  title="앞으로"
                  disabled={i === 0}
                  onClick={() => {
                    const n = [...cats];
                    [n[i - 1], n[i]] = [n[i], n[i - 1]];
                    saveCats(n);
                  }}
                >
                  ‹
                </button>
                {c}
                <button
                  className="ghost small danger"
                  title="목록에서 삭제"
                  onClick={() => confirm(`'${c}' 항목을 목록에서 삭제할까요? (이미 입력한 행은 그대로 둡니다)`) && saveCats(cats.filter((x) => x !== c))}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
          <div className="row">
            <input
              value={newCat}
              placeholder="새 항목 이름"
              onChange={(e) => setNewCat(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addCat()}
            />
            <button onClick={addCat}>추가</button>
            <button className="ghost" onClick={() => confirm("기본 항목 목록으로 되돌릴까요?") && saveCats(CATEGORIES)}>
              기본값으로
            </button>
            <span className="muted small">목록은 모든 달에 공통으로 쓰입니다. ‹ 로 순서를 바꾸면 합계표 순서도 바뀝니다.</span>
          </div>
        </section>
      )}

      <section className="sheet">
        <div className="sheet-head">
          <div className="sheet-title">
            <h1>{title} 경비내역서</h1>
            <div className="period">
              [
              <input value={sheet.periodStart} onChange={(e) => update({ periodStart: e.target.value })} />~
              <input value={sheet.periodEnd} onChange={(e) => update({ periodEnd: e.target.value })} />]
            </div>
          </div>
          <table className="sign">
            <tbody>
              <tr>
                <th>감사</th>
                <th>회장</th>
              </tr>
              <tr>
                <td></td>
                <td></td>
              </tr>
            </tbody>
          </table>
        </div>

        <table className="table expense">
          <thead>
            <tr>
              <th className="date">일 자</th>
              <th>사용처</th>
              <th>내 용</th>
              <th className="amt">총금액</th>
              <th>비 고</th>
              <th className="cat">관리비부과항목</th>
              <th className="no-print"></th>
            </tr>
          </thead>
          <tbody>
            <tr className="carry">
              <td></td>
              <td></td>
              <td className="center">전일(전월) 이월금액</td>
              <td>
                <input
                  className="num"
                  value={sheet.carryOver}
                  onChange={(e) => update({ carryOver: e.target.value })}
                  onBlur={(e) => {
                    const n = parseAmount(e.target.value);
                    update({ carryOver: n == null ? "" : fmt(n) });
                  }}
                />
              </td>
              <td></td>
              <td></td>
              <td className="no-print"></td>
            </tr>
            {sheet.rows.map((r, i) => (
              <tr key={i} className={!r.desc && !r.amount && !r.vendor ? "empty" : ""}>
                <td>
                  <input
                    type="date"
                    className={r.date ? "" : "blank"}
                    min={`${prevMonth(ym)}-01`}
                    max={`${ym}-${String(lastDay(ym)).padStart(2, "0")}`}
                    value={r.date}
                    onChange={(e) => updateRow(i, { date: e.target.value })}
                  />
                </td>
                <td>
                  <input value={r.vendor} onChange={(e) => updateRow(i, { vendor: e.target.value })} />
                </td>
                <td>
                  <input value={r.desc} onChange={(e) => updateRow(i, { desc: e.target.value })} />
                </td>
                <td>
                  <input
                    className="num"
                    inputMode="numeric"
                    value={r.amount}
                    onChange={(e) => updateRow(i, { amount: e.target.value })}
                    onBlur={(e) => {
                      const n = parseAmount(e.target.value);
                      updateRow(i, { amount: n == null ? "" : fmt(n) });
                    }}
                  />
                </td>
                <td>
                  <input value={r.note} onChange={(e) => updateRow(i, { note: e.target.value })} />
                </td>
                <td>
                  <select value={r.category} onChange={(e) => updateRow(i, { category: e.target.value })}>
                    <option value=""></option>
                    {cats.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                    {r.category && !cats.includes(r.category) && <option value={r.category}>{r.category}</option>}
                  </select>
                </td>
                <td className="no-print row-actions">
                  <button className="ghost small" title="아래에 빈 행 추가" onClick={() => insertRowAfter(i)}>
                    +
                  </button>
                  <button
                    className="ghost small danger"
                    title="행 삭제"
                    onClick={() => update({ rows: sheet.rows.filter((_, j) => j !== i) })}
                  >
                    ×
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={2}></td>
              <th>합 계</th>
              <th className="right">{fmt(totals.sum)}</th>
              <td colSpan={3}></td>
            </tr>
          </tfoot>
        </table>

        <h2 className="sub">관리비부과항목별 합계</h2>
        <table className="table expense summary">
          <thead>
            <tr>
              <th>관리비부과항목</th>
              <th className="cnt">건수</th>
              <th className="amt">금액</th>
              <th className="chk no-print" title="고지서에 입력한 항목 체크">확인</th>
            </tr>
          </thead>
          <tbody>
            {totals.byCat.length === 0 && (
              <tr>
                <td colSpan={4} className="muted pad">
                  금액과 관리비부과항목을 입력하면 항목별로 합산됩니다.
                </td>
              </tr>
            )}
            {totals.byCat.map(([c, n, k]) => (
              <tr key={c} className={sheet.checked?.includes(c) ? "done" : ""}>
                <td className="pad">{c}</td>
                <td className="pad right">{k}</td>
                <td className="pad right">{fmt(n)}</td>
                <td className="chk no-print">
                  <input
                    type="checkbox"
                    aria-label={`${c} 고지서 입력 확인`}
                    checked={sheet.checked?.includes(c) ?? false}
                    onChange={(e) => {
                      const cur = sheet.checked ?? [];
                      update({ checked: e.target.checked ? [...cur, c] : cur.filter((x) => x !== c) });
                    }}
                  />
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th>합 계</th>
              <th className="right">{totals.byCat.reduce((x, [, , k]) => x + k, 0)}</th>
              <th className="right">{fmt(totals.sum)}</th>
              <th className="chk no-print small">
                {totals.byCat.filter(([c]) => sheet.checked?.includes(c)).length}/{totals.byCat.length}
              </th>
            </tr>
          </tfoot>
        </table>
      </section>
      <p className="muted small no-print">
        입력 내용은 서버에 자동 저장되어 다른 컴퓨터·휴대폰에서도 같은 내용이 보입니다. 잘못 지웠을 때는 [이전 버전]에서 되돌릴 수 있습니다.
      </p>
    </>
  );
}
