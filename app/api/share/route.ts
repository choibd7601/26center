import { NextResponse } from "next/server";
import { addDays, hashCode, info, isAdmin, listShares, getShare, newCode, newToken, putShare, redis, type Share } from "@/lib/server/share";
import { randomBytes } from "node:crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// 변호사 공유 링크 관리 (관리자 전용)
function guard(req: Request) {
  if (!process.env.ACCESS_CODE) return NextResponse.json({ error: "no-access-code" }, { status: 503 });
  if (!isAdmin(req)) return NextResponse.json({ error: "auth" }, { status: 401 });
  const r = redis();
  if (!r) return NextResponse.json({ error: "not-configured" }, { status: 503 });
  return r;
}

// GET: 공유 목록
export async function GET(req: Request) {
  const r = guard(req);
  if (r instanceof NextResponse) return r;
  const shares = (await listShares(r)).map(info).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return NextResponse.json({ shares });
}

// POST { label, caseIds, days, mask, who } → 새 링크 + 열람코드(이때 한 번만 보여 줌)
export async function POST(req: Request) {
  const r = guard(req);
  if (r instanceof NextResponse) return r;
  const b = (await req.json().catch(() => ({}))) as { label?: string; caseIds?: string[]; days?: number; mask?: boolean; who?: string };
  const caseIds = (b.caseIds ?? []).filter((id) => /^[a-z0-9]{4,40}$/.test(id)).slice(0, 200);
  if (!caseIds.length) return NextResponse.json({ error: "공유할 사건을 고르세요." }, { status: 400 });
  const days = Math.min(365, Math.max(1, Math.round(Number(b.days) || 90)));
  const code = newCode();
  const salt = randomBytes(12).toString("hex");
  const s: Share = {
    token: newToken(),
    label: String(b.label ?? "").slice(0, 80),
    caseIds,
    salt,
    codeHash: hashCode(salt, code),
    mask: b.mask !== false,
    expires: addDays(days),
    revoked: false,
    fails: 0,
    createdAt: new Date().toISOString(),
    createdBy: String(b.who ?? "").slice(0, 40),
    views: [],
    notes: [],
  };
  await putShare(r, s);
  return NextResponse.json({ share: info(s), code });
}

// PATCH { token, action: "revoke" | "extend" | "newCode", days? }
export async function PATCH(req: Request) {
  const r = guard(req);
  if (r instanceof NextResponse) return r;
  const b = (await req.json().catch(() => ({}))) as { token?: string; action?: string; days?: number };
  const s = await getShare(r, String(b.token ?? ""));
  if (!s) return NextResponse.json({ error: "not-found" }, { status: 404 });
  let code: string | undefined;
  if (b.action === "revoke") s.revoked = true;
  else if (b.action === "extend") {
    s.expires = addDays(Math.min(365, Math.max(1, Math.round(Number(b.days) || 30))));
    s.revoked = false;
  } else if (b.action === "newCode") {
    code = newCode();
    s.salt = randomBytes(12).toString("hex");
    s.codeHash = hashCode(s.salt, code);
    s.fails = 0;
  } else return NextResponse.json({ error: "bad-action" }, { status: 400 });
  await putShare(r, s);
  return NextResponse.json({ share: info(s), code });
}
