"use client";

import { use, useEffect, useState } from "react";
import "../../collection/collection.css";
import CaseSummary from "@/components/collection/CaseSummary";
import { downloadAttachment } from "@/lib/shareClient";
import type { Case } from "@/lib/collection";

type Note = { at: string; caseId: string; text: string };
type Data = { label: string; expires: string; mask: boolean; cases: Case[]; notes: Note[] };

// 변호사 열람 화면: 사이트 비밀번호 없이, 공유 링크 + 열람코드로 고른 사건만 읽기 전용으로 본다
export default function SharePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const KEY = `26center:share:${token}`;
  const [code, setCode] = useState("");
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function open(c: string) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/share/view", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, code: c }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        sessionStorage.removeItem(KEY);
        setData(null);
        setError(j.error || "열 수 없습니다.");
      } else {
        sessionStorage.setItem(KEY, c);
        setCode(c);
        setData(j as Data);
      }
    } catch {
      setError("서버에 연결할 수 없습니다.");
    }
    setBusy(false);
  }

  useEffect(() => {
    const saved = sessionStorage.getItem(KEY);
    if (saved) void open(saved);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!data)
    return (
      <form
        className="card login"
        onSubmit={(e) => {
          e.preventDefault();
          void open(code);
        }}
      >
        <h1>26센터 관리단 미납 사건 자료</h1>
        <p className="muted small" style={{ margin: 0 }}>관리단에서 받은 열람코드를 입력하세요. 이 화면은 읽기 전용입니다.</p>
        <label htmlFor="code">열람코드</label>
        <input id="code" autoFocus autoComplete="off" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
        <button type="submit" disabled={busy || !code}>{busy ? "확인 중…" : "열기"}</button>
        {error && <p className="error">{error}</p>}
      </form>
    );

  return (
    <div className="sh">
      <div className="row no-print" style={{ justifyContent: "space-between" }}>
        <h1 style={{ margin: 0 }}>26센터 관리단 미납 사건 자료</h1>
        <span className="row" style={{ margin: 0 }}>
          <button className="ghost" onClick={() => window.print()}>인쇄 / PDF 저장</button>
          <button
            className="ghost"
            onClick={() => {
              sessionStorage.removeItem(KEY);
              setData(null);
              setCode("");
            }}
          >
            닫기
          </button>
        </span>
      </div>
      <p className="muted small no-print">
        {data.label && `${data.label} 님께 공유된 자료입니다. `}
        {data.expires}까지 열람할 수 있습니다.{data.mask && " 연락처는 일부 가려져 있습니다."} 열람 기록이 관리단에 남습니다.
      </p>
      {data.cases.length === 0 && <p className="card">지금 볼 수 있는 사건이 없습니다. (종결되었거나 관리단이 정리한 사건은 빠집니다)</p>}
      {data.cases.map((c) => (
        <CaseSummary
          key={c.id}
          c={c}
          onDownload={async (a) => {
            const e = await downloadAttachment(a, { token, code });
            if (e) alert(e);
          }}
        >
          <LawyerNotes token={token} code={code} caseId={c.id} notes={data.notes.filter((n) => n.caseId === c.id)} onSaved={(notes) => setData({ ...data, notes })} />
        </CaseSummary>
      ))}
    </div>
  );
}

function LawyerNotes({ token, code, caseId, notes, onSaved }: { token: string; code: string; caseId: string; notes: Note[]; onSaved: (n: Note[]) => void }) {
  const [text, setText] = useState("");
  const [msg, setMsg] = useState("");
  async function save() {
    setMsg("");
    const res = await fetch("/api/share/note", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, code, caseId, text }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) return setMsg(j.error || "저장하지 못했습니다.");
    setText("");
    setMsg("관리단에 전달했습니다.");
    onSaved(j.notes);
  }
  return (
    <div className="cs-block">
      <h3>변호사 의견·진행 메모</h3>
      {notes.map((n, i) => (
        <div key={i} className="cl-note"><span className="muted small">{n.at.slice(0, 16).replace("T", " ")}</span>{"\n"}{n.text}</div>
      ))}
      <div className="no-print">
        <textarea className="cl-paste" style={{ minHeight: 70 }} placeholder="사건번호, 기일, 필요한 자료 등을 적어 주시면 관리단이 확인 후 대장에 반영합니다." value={text} onChange={(e) => setText(e.target.value)} />
        <div className="row">
          <button className="small" disabled={!text.trim()} onClick={save}>메모 남기기</button>
          {msg && <span className="small muted">{msg}</span>}
        </div>
      </div>
    </div>
  );
}
