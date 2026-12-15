// 변호사 공유(서버 전용): 공유 링크 기록, 열람코드 확인, 사건 정리.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { Redis } from "@upstash/redis";
import { maskPhone, normalizeCase, type Case } from "@/lib/collection";

export const PREFIX = "26center:";
const SHARE_PREFIX = "26center:share:";
const SHARE_INDEX = "26center:shares";
const MAX_FAILS = 10; // 열람코드를 이만큼 틀리면 잠금
const MAX_VIEWS = 200;

export function redis() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  return new Redis({ url, token });
}

/** 사이트 비밀번호(관리자) 확인 */
export function isAdmin(req: Request) {
  const code = process.env.ACCESS_CODE;
  return !!code && req.headers.get("x-access-code") === code;
}

export type ShareView = { at: string; ua: string };
export type ShareNote = { at: string; caseId: string; text: string };
export type Share = {
  token: string;
  label: string; // 받는 사람 (예: 법무법인 ○○ 김변호사)
  caseIds: string[];
  salt: string;
  codeHash: string;
  mask: boolean; // 연락처 가리기
  expires: string; // YYYY-MM-DD (이날까지 열람 가능)
  revoked: boolean;
  fails: number;
  createdAt: string;
  createdBy: string;
  views: ShareView[];
  notes: ShareNote[];
};
/** 관리자 화면에 보내는 모양 (열람코드 정보 제외) */
export type ShareInfo = Omit<Share, "salt" | "codeHash">;

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export function newCode() {
  const b = randomBytes(8);
  return Array.from(b, (x) => CODE_CHARS[x % CODE_CHARS.length]).join("");
}
export const newToken = () => randomBytes(18).toString("base64url");
export const hashCode = (salt: string, code: string) => createHash("sha256").update(`${salt}:${code.trim().toUpperCase()}`).digest("hex");

export const kstToday = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
export function addDays(days: number) {
  return new Date(Date.now() + 9 * 3600e3 + days * 864e5).toISOString().slice(0, 10);
}

const parse = (raw: unknown): Share | null => {
  if (!raw) return null;
  const v = (typeof raw === "string" ? JSON.parse(raw) : raw) as Share;
  return v && v.token ? { ...v, views: v.views ?? [], notes: v.notes ?? [], fails: v.fails ?? 0 } : null;
};
export async function getShare(r: Redis, token: string) {
  if (!/^[A-Za-z0-9_-]{16,40}$/.test(token)) return null;
  return parse(await r.get(SHARE_PREFIX + token));
}
export async function putShare(r: Redis, s: Share) {
  await r.set(SHARE_PREFIX + s.token, JSON.stringify(s));
  await r.sadd(SHARE_INDEX, s.token);
}
export async function listShares(r: Redis): Promise<Share[]> {
  const tokens = (await r.smembers(SHARE_INDEX)) as string[];
  if (!tokens.length) return [];
  const vals = await r.mget<unknown[]>(...tokens.map((t) => SHARE_PREFIX + t));
  return vals.map(parse).filter((x): x is Share => !!x);
}
export function info(s: Share): ShareInfo {
  const { salt: _s, codeHash: _h, ...rest } = s;
  return rest;
}

export type ShareState = "ok" | "expired" | "revoked" | "locked";
export function stateOf(s: Share): ShareState {
  if (s.revoked) return "revoked";
  if (s.fails >= MAX_FAILS) return "locked";
  if (s.expires < kstToday()) return "expired";
  return "ok";
}

/** 링크 + 열람코드 확인. 틀리면 실패 횟수를 올린다. */
export async function openShare(r: Redis, token: string, code: string, ua = ""): Promise<{ share: Share } | { error: string; status: number }> {
  const s = await getShare(r, token);
  if (!s) return { error: "공유 링크가 없거나 회수되었습니다.", status: 404 };
  const st = stateOf(s);
  if (st === "revoked") return { error: "관리단이 이 공유 링크를 회수했습니다.", status: 403 };
  if (st === "locked") return { error: "열람코드를 여러 번 틀려 잠겼습니다. 관리단에 새 링크를 요청하세요.", status: 403 };
  if (st === "expired") return { error: `열람 기간(${s.expires}까지)이 지났습니다. 관리단에 연장을 요청하세요.`, status: 403 };
  const a = Buffer.from(hashCode(s.salt, code || ""), "hex");
  const b = Buffer.from(s.codeHash, "hex");
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    s.fails += 1;
    await putShare(r, s);
    await new Promise((res) => setTimeout(res, 800));
    return { error: `열람코드가 맞지 않습니다. (${MAX_FAILS - s.fails}번 더 틀리면 잠깁니다)`, status: 401 };
  }
  return { share: s };
}

export async function logView(r: Redis, s: Share, ua: string) {
  s.fails = 0;
  s.views = [...s.views, { at: new Date().toISOString(), ua: ua.slice(0, 120) }].slice(-MAX_VIEWS);
  await putShare(r, s);
}

const unwrap = (raw: unknown) => {
  if (raw == null) return null;
  const v = typeof raw === "string" ? JSON.parse(raw) : raw;
  return v && typeof v === "object" && (v as { _env?: number })._env === 1 ? (v as { value: unknown }).value : v;
};

export async function loadCase(r: Redis, id: string): Promise<Case | null> {
  if (!/^[a-z0-9]{4,40}$/.test(id)) return null;
  return normalizeCase(unwrap(await r.get(`${PREFIX}cases:${id}`)), id);
}

/** 변호사에게 보여 줄 사건: 휴지통·종결 사건 제외, 내부 메모 제외, 공유한 첨부만, 연락처 가리기 */
export async function sharedCases(r: Redis, s: Share): Promise<Case[]> {
  const out: Case[] = [];
  for (const id of s.caseIds) {
    const c = await loadCase(r, id);
    if (!c || c.deleted || c.stage === "closed") continue;
    out.push({
      ...c,
      memo: "",
      ownerPhone: s.mask ? maskPhone(c.ownerPhone) : c.ownerPhone,
      tenantPhone: s.mask ? maskPhone(c.tenantPhone) : c.tenantPhone,
      attachments: c.attachments.filter((a) => a.shared),
      history: c.history.map((h) => ({ ...h, who: "" })),
    });
  }
  return out;
}
