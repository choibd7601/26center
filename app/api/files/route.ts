import { NextResponse } from "next/server";
import { del, get } from "@vercel/blob";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { isAdmin, loadCase, openShare, redis } from "@/lib/server/share";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// 사건 첨부파일. 파일은 Vercel Blob 에 비공개(private)로 두고, 이 경로를 거쳐서만 내려받는다.
const MAX_BYTES = 50 * 1024 * 1024;
const PATH_RE = /^cases\/([a-z0-9]{4,40})\/[^/]+$/;
const noBlob = () =>
  NextResponse.json({ error: "첨부파일 저장소(Vercel Blob)가 연결되지 않았습니다. Vercel > Storage 에서 Blob 을 프로젝트에 연결하세요." }, { status: 503 });

// POST (관리자): 브라우저 → Blob 직접 올리기용 토큰 발급
export async function POST(req: Request) {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return noBlob();
  if (!isAdmin(req)) return NextResponse.json({ error: "auth" }, { status: 401 });
  const body = (await req.json()) as HandleUploadBody;
  try {
    const res = await handleUpload({
      body,
      request: req,
      onBeforeGenerateToken: async (pathname) => {
        if (!PATH_RE.test(pathname)) throw new Error("bad-path");
        return { maximumSizeInBytes: MAX_BYTES, addRandomSuffix: true };
      },
    });
    return NextResponse.json(res);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}

// PUT { path, token?, code? } → 파일 내려받기. 관리자는 비밀번호, 변호사는 공유 링크 + 열람코드.
export async function PUT(req: Request) {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return noBlob();
  const b = (await req.json().catch(() => ({}))) as { path?: string; token?: string; code?: string };
  const path = String(b.path ?? "");
  const m = path.match(PATH_RE);
  if (!m) return NextResponse.json({ error: "bad-path" }, { status: 400 });
  if (!isAdmin(req)) {
    const r = redis();
    if (!r) return NextResponse.json({ error: "not-configured" }, { status: 503 });
    const res = await openShare(r, String(b.token ?? ""), String(b.code ?? ""));
    if ("error" in res) return NextResponse.json({ error: res.error }, { status: res.status });
    if (!res.share.caseIds.includes(m[1])) return NextResponse.json({ error: "forbidden" }, { status: 403 });
    const c = await loadCase(r, m[1]);
    if (!c || c.deleted || c.stage === "closed" || !c.attachments.some((a) => a.path === path && a.shared))
      return NextResponse.json({ error: "공유되지 않은 파일입니다." }, { status: 403 });
  }
  const f = await get(path, { access: "private" });
  if (!f || f.statusCode !== 200) return NextResponse.json({ error: "파일을 찾을 수 없습니다." }, { status: 404 });
  return new Response(f.stream, {
    headers: { "content-type": f.blob.contentType || "application/octet-stream", "cache-control": "no-store" },
  });
}

// DELETE { path } (관리자)
export async function DELETE(req: Request) {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return noBlob();
  if (!isAdmin(req)) return NextResponse.json({ error: "auth" }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as { path?: string };
  if (!PATH_RE.test(String(b.path ?? ""))) return NextResponse.json({ error: "bad-path" }, { status: 400 });
  await del(String(b.path));
  return NextResponse.json({ ok: true });
}
