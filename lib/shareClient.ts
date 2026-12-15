"use client";

// 변호사 공유·첨부파일 (브라우저 쪽)
import { getAccessCode } from "@/lib/store";
import type { Attachment } from "@/lib/collection";

export type ShareInfo = {
  token: string;
  label: string;
  caseIds: string[];
  mask: boolean;
  expires: string;
  revoked: boolean;
  fails: number;
  createdAt: string;
  createdBy: string;
  views: { at: string; ua: string }[];
  notes: { at: string; caseId: string; text: string }[];
};

const h = () => ({ "content-type": "application/json", "x-access-code": getAccessCode() });
async function err(res: Response) {
  const j = (await res.json().catch(() => ({}))) as { error?: string };
  if (res.status === 401) return "비밀번호를 다시 입력해야 합니다.";
  if (j.error === "not-configured") return "서버 저장소가 설정되지 않았습니다.";
  return j.error || `요청 실패 (${res.status})`;
}

export async function fetchShares(): Promise<{ shares?: ShareInfo[]; error?: string }> {
  try {
    const res = await fetch("/api/share", { headers: h(), cache: "no-store" });
    if (!res.ok) return { error: await err(res) };
    return (await res.json()) as { shares: ShareInfo[] };
  } catch {
    return { error: "서버에 연결할 수 없습니다." };
  }
}

export async function createShare(body: { label: string; caseIds: string[]; days: number; mask: boolean; who: string }) {
  try {
    const res = await fetch("/api/share", { method: "POST", headers: h(), body: JSON.stringify(body) });
    if (!res.ok) return { error: await err(res) };
    return (await res.json()) as { share: ShareInfo; code: string };
  } catch {
    return { error: "서버에 연결할 수 없습니다." };
  }
}

export async function patchShare(token: string, action: "revoke" | "extend" | "newCode", days?: number) {
  try {
    const res = await fetch("/api/share", { method: "PATCH", headers: h(), body: JSON.stringify({ token, action, days }) });
    if (!res.ok) return { error: await err(res) };
    return (await res.json()) as { share: ShareInfo; code?: string };
  } catch {
    return { error: "서버에 연결할 수 없습니다." };
  }
}

export const shareUrl = (token: string) => `${window.location.origin}/share/${token}`;

function saveBlob(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 2000);
}

/** 첨부 내려받기. 관리자는 비밀번호로, 변호사는 링크 토큰과 열람코드로 */
export async function downloadAttachment(a: Attachment, share?: { token: string; code: string }): Promise<string | null> {
  try {
    const res = await fetch("/api/files", {
      method: "PUT",
      headers: share ? { "content-type": "application/json" } : h(),
      body: JSON.stringify({ path: a.path, ...share }),
    });
    if (!res.ok) return await err(res);
    saveBlob(await res.blob(), a.name);
    return null;
  } catch {
    return "서버에 연결할 수 없습니다.";
  }
}

/** 첨부 올리기 (브라우저 → Vercel Blob 비공개 저장소로 바로) */
export async function uploadAttachment(caseId: string, file: File, onProgress?: (pct: number) => void) {
  const { upload } = await import("@vercel/blob/client");
  const safe = file.name.replace(/[\\/]/g, "_").slice(-120) || "file";
  const r = await upload(`cases/${caseId}/${safe}`, file, {
    access: "private",
    handleUploadUrl: "/api/files",
    headers: { "x-access-code": getAccessCode() },
    multipart: file.size > 8 * 1024 * 1024,
    onUploadProgress: (e) => onProgress?.(e.percentage),
  });
  return { path: r.pathname, type: r.contentType || file.type };
}

export async function deleteAttachment(path: string) {
  try {
    const res = await fetch("/api/files", { method: "DELETE", headers: h(), body: JSON.stringify({ path }) });
    return res.ok ? null : await err(res);
  } catch {
    return "서버에 연결할 수 없습니다.";
  }
}
