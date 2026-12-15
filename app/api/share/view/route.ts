import { NextResponse } from "next/server";
import { logView, openShare, redis, sharedCases } from "@/lib/server/share";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST { token, code } → 변호사 열람 (읽기 전용)
export async function POST(req: Request) {
  const r = redis();
  if (!r) return NextResponse.json({ error: "서버 저장소가 설정되지 않았습니다." }, { status: 503 });
  const b = (await req.json().catch(() => ({}))) as { token?: string; code?: string };
  const ua = req.headers.get("user-agent") ?? "";
  const res = await openShare(r, String(b.token ?? ""), String(b.code ?? ""), ua);
  if ("error" in res) return NextResponse.json({ error: res.error }, { status: res.status });
  const s = res.share;
  await logView(r, s, ua);
  const cases = await sharedCases(r, s);
  return NextResponse.json({ label: s.label, expires: s.expires, mask: s.mask, cases, notes: s.notes });
}
