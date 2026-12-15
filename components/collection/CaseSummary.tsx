"use client";

import { FIELDS, LEDGERS, LEDGER_TITLE, STAGE_LABEL, fmtSize, inLedger, money, remaining, won, type Attachment, type Case, type LedgerKey, type Row } from "@/lib/collection";

// 사건 요약서: 변호사 열람 화면과 관리자 인쇄에 같이 쓴다 (읽기 전용)
export default function CaseSummary({
  c,
  onDownload,
  children,
}: {
  c: Case;
  onDownload?: (a: Attachment) => void;
  children?: React.ReactNode;
}) {
  const rows = (k: LedgerKey): Row[] => (k === "certified" ? c.certified : c[k] ? [c[k] as Row] : []);
  return (
    <section className="cs">
      <h2 className="cs-title">
        {c.unit}호 미납 사건 요약 <span className={`cl-stage s-${c.stage}`}>{STAGE_LABEL[c.stage]}</span>
      </h2>
      <table className="cs-kv">
        <tbody>
          <tr><th>호실</th><td>{c.unit}</td><th>현재 단계</th><td>{STAGE_LABEL[c.stage]}</td></tr>
          <tr><th>소유주</th><td>{c.owner}</td><th>연락처</th><td>{c.ownerPhone}</td></tr>
          <tr><th>입주자</th><td>{c.tenant}</td><th>연락처</th><td>{c.tenantPhone}</td></tr>
          <tr><th>송달 주소</th><td colSpan={3}>{c.address}</td></tr>
          <tr>
            <th>미납금</th><td>{money(c.amount)}원 {c.amountDate && <span className="muted">({c.amountDate} 기준)</span>}</td>
            <th>미납 개월 / 최초 미납월</th><td>{[c.months && `${c.months}개월`, c.firstUnpaid].filter(Boolean).join(" / ")}</td>
          </tr>
          {c.auction?.distAmount && (
            <tr><th>미회수 잔액</th><td colSpan={3}>{won(remaining(c))}원</td></tr>
          )}
        </tbody>
      </table>

      {LEDGERS.filter((k) => inLedger(c, k)).map((k) => (
        <div key={k} className="cs-block">
          <h3>{LEDGER_TITLE[k].replace(" 관리대장", "").replace(" 발송대장", "")}</h3>
          {rows(k).map((r, i) => {
            const filled = FIELDS[k].filter((f) => (r[f.k] ?? "").trim());
            return (
              <table key={i} className="cs-kv">
                <tbody>
                  {filled.length === 0 && <tr><td className="muted">기록 없음</td></tr>}
                  {filled.map((f) => (
                    <tr key={f.k}>
                      <th>{f.label}</th>
                      <td style={{ whiteSpace: "pre-wrap" }}>{f.type === "money" ? `${money(r[f.k])}원` : r[f.k]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            );
          })}
        </div>
      ))}

      {c.lawyerNote.trim() && (
        <div className="cs-block">
          <h3>관리단 메모 (변호사 참고)</h3>
          <p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{c.lawyerNote}</p>
        </div>
      )}

      <div className="cs-block">
        <h3>첨부 자료</h3>
        {c.attachments.length === 0 ? (
          <p className="muted small" style={{ margin: 0 }}>첨부 자료가 없습니다.</p>
        ) : (
          <ul className="cs-files">
            {c.attachments.map((a) => (
              <li key={a.id}>
                {onDownload ? <a onClick={() => onDownload(a)}>{a.name}</a> : a.name}
                <span className="muted small"> · {a.stage} · {fmtSize(a.size)} · {a.at.slice(0, 10)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {c.history.length > 0 && (
        <div className="cs-block">
          <h3>진행 경과</h3>
          <ul className="cl-hist">
            {c.history.map((h, i) => (
              <li key={i}><span className="t">{h.at.slice(0, 10)}</span>{h.text}</li>
            ))}
          </ul>
        </div>
      )}
      {children}
      <p className="cs-foot">26센터 관리단</p>
    </section>
  );
}
