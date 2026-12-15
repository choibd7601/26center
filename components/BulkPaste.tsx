"use client";

import { useMemo, useState } from "react";
import { parseBulk, parseNum, type BulkRow } from "@/lib/bulkPaste";

type Props = {
  ym: string;
  existing: BulkRow[];
  categories: string[];
  onApply: (rows: BulkRow[], newCategories: string[]) => void;
  onClose: () => void;
};

const fmt = (n: number) => n.toLocaleString("ko-KR");

export default function BulkPaste({ ym, existing, categories, onApply, onClose }: Props) {
  const [text, setText] = useState("");
  // 사용자가 직접 뺀 줄 번호 (오류 없는 줄은 기본으로 모두 넣는다)
  const [excluded, setExcluded] = useState<Set<number>>(new Set());
  const [addCats, setAddCats] = useState(true);

  const parsed = useMemo(() => parseBulk(text, { ym, existing, categories }), [text, ym, existing, categories]);
  const ok = (l: (typeof parsed.lines)[number]) => l.errors.length === 0 && !excluded.has(l.line);
  const chosen = parsed.lines.filter(ok);
  const errorCount = parsed.lines.filter((l) => l.errors.length).length;
  const dupCount = parsed.lines.filter((l) => l.dupOf != null || l.dupExisting).length;
  const sum = chosen.reduce((s, l) => s + (parseNum(l.row.amount) ?? 0), 0);
  const unknownCats = [...new Set(chosen.map((l) => l.row.category).filter((c) => c && !categories.includes(c)))];

  const toggle = (line: number) => {
    const n = new Set(excluded);
    if (n.has(line)) n.delete(line);
    else n.add(line);
    setExcluded(n);
  };

  function apply() {
    if (!chosen.length) return;
    onApply(
      chosen.map((l) => l.row),
      addCats ? unknownCats : [],
    );
    setText("");
    setExcluded(new Set());
  }

  return (
    <section className="card no-print bulk">
      <div className="row">
        <h2 style={{ margin: 0 }}>벌크 입력 (엑셀에서 붙여넣기)</h2>
        <button className="ghost small" onClick={onClose}>
          닫기
        </button>
      </div>
      <p className="muted small">
        엑셀에서 여러 행을 복사해 아래 칸에 붙여넣으세요. 열 순서는 <b>날짜 · 거래처 · 금액 · 담당자 · 결제수단 · 내역 · 금액 · 비고 · 계정과목</b>{" "}
        또는 이 화면과 같은 <b>일자 · 사용처 · 내용 · 총금액 · 비고 · 관리비부과항목</b>을 알아봅니다. 담당자와 결제수단은 비고 칸에 들어갑니다.
        날짜가 지난달이어도 지금 열어 둔 달 경비내역서에 들어갑니다. 미리보기를 확인한 뒤 [추가]를 눌러야 경비내역서에 들어갑니다.
      </p>
      <textarea
        className="bulk-input"
        rows={6}
        value={text}
        placeholder={"2026-11-21\t한국전력\t12,177,040\t이희숙\t인터넷뱅킹\t11월 전기요금\t12,177,040\t\t전기요금"}
        onChange={(e) => {
          setText(e.target.value);
          setExcluded(new Set());
        }}
      />

      {parsed.lines.length > 0 && (
        <>
          <p className="small">
            읽은 행 {parsed.lines.length}개
            {parsed.blank > 0 && ` (빈 줄 ${parsed.blank}개 건너뜀)`} · 추가할 행 <b>{chosen.length}개</b> · 합계 <b>{fmt(sum)}원</b>
            {errorCount > 0 && <span className="error"> · 오류 {errorCount}행은 추가하지 않습니다</span>}
            {dupCount > 0 && <span className="dup-text"> · 중복 가능 {dupCount}행 (실제로 따로 쓴 돈이면 그대로 두세요)</span>}
          </p>
          <div className="bulk-scroll">
            <table className="table bulk-preview">
              <thead>
                <tr>
                  <th>추가</th>
                  <th>줄</th>
                  <th>일자</th>
                  <th>사용처</th>
                  <th>내용</th>
                  <th className="right">총금액</th>
                  <th>비고</th>
                  <th>부과항목</th>
                  <th>확인할 점</th>
                </tr>
              </thead>
              <tbody>
                {parsed.lines.map((l) => {
                  const dup = l.dupOf != null || l.dupExisting;
                  const cls = l.errors.length ? "bad" : dup ? "dup" : l.warnings.length ? "warned" : "";
                  return (
                    <tr key={l.line} className={`${cls} ${ok(l) ? "" : "off"}`}>
                      <td>
                        <input
                          type="checkbox"
                          checked={ok(l)}
                          disabled={l.errors.length > 0}
                          onChange={() => toggle(l.line)}
                        />
                      </td>
                      <td className="muted">{l.line}</td>
                      <td>{l.row.date}</td>
                      <td>{l.row.vendor}</td>
                      <td>{l.row.desc}</td>
                      <td className="right">{l.row.amount}</td>
                      <td className="small">{l.row.note}</td>
                      <td>{l.row.category}</td>
                      <td className="small">
                        {l.errors.map((e) => (
                          <div key={e} className="error">
                            {e}
                          </div>
                        ))}
                        {l.dupOf != null && <div className="dup-text">중복 가능: {l.dupOf}번째 줄과 같음</div>}
                        {l.dupExisting && <div className="dup-text">중복 가능: 이미 경비내역서에 있음</div>}
                        {l.warnings.map((w) => (
                          <div key={w} className="muted">
                            {w}
                          </div>
                        ))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {unknownCats.length > 0 && (
            <label className="small" style={{ display: "block", margin: "8px 0" }}>
              <input type="checkbox" checked={addCats} onChange={(e) => setAddCats(e.target.checked)} /> 목록에 없는 부과항목{" "}
              {unknownCats.length}개({unknownCats.join(", ")})를 관리비부과항목 목록에 추가
            </label>
          )}
          <div className="row">
            <button onClick={apply} disabled={!chosen.length}>
              {chosen.length}행 경비내역서에 추가
            </button>
            <span className="muted small">기존 행 뒤에 붙습니다. 추가 전 내용은 [이전 버전]에 보관됩니다.</span>
          </div>
        </>
      )}
    </section>
  );
}
