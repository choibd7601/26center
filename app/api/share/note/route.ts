import { NextResponse } from "next/server";
import { openShare, putShare, redis } from "@/lib/server/share";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST { token, code, caseId, text } → 변호사 의견·진행 메모 남기기 (사건 자체는 바꾸지 않음)
export async function POST(req: Request) {
  const r = redis();
  if (!r) return NextResponse.json({ error: "서버 저장소가 설정되지 않았습니다." }, { status: 503 });
  const b = (await req.json().catch(() => ({}))) as { token?: string; code?: string; caseId?: string; text?: string };
  const res = await openShare(r, String(b.token ?? ""), String(b.code ?? ""));
  if ("error" in res) return NextResponse.json({ error: res.error }, { status: res.status });
  const s = res.share;
  const caseId = String(b.caseId ?? "");
  const text = String(b.text ?? "").trim().slice(0, 2000);
  if (!s.caseIds.includes(caseId) || !text) return NextResponse.json({ error: "bad-request" }, { status: 400 });
  if (s.notes.length >= 500) return NextResponse.json({ error: "메모가 너무 많습니다. 관리단에 연락하세요." }, { status: 400 });
  s.notes = [...s.notes, { at: new Date().toISOString(), caseId, text }];
  await putShare(r, s);
  return NextResponse.json({ notes: s.notes });
}
