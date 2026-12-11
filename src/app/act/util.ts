import "server-only";
import { redirect } from "next/navigation";
import { requireUser, toActor } from "@/lib/session";

export const s = (f: FormData, k: string) => (f.get(k) as string | null)?.trim() ?? "";
export const opt = (f: FormData, k: string) => s(f, k) || null;
export const n = (f: FormData, k: string) => { const v = Number(s(f, k).replace(/[$,%\s]/g, "")); if (!Number.isFinite(v)) throw new Error(`${k} must be a number`); return v; };
export const fail = (to: string, msg: string): never => redirect(`${to}${to.includes("?") ? "&" : "?"}error=${encodeURIComponent(msg)}`);
export async function ctx() { const user = await requireUser(); return { user, actor: toActor(user), a: { id: user.id, orgId: user.orgId } }; }
export function need(ok: boolean) { if (!ok) throw new Error("Not allowed for your role."); }
/** Run fn; on a domain error, send the user back to `to` with the message. */
export async function attempt<T>(to: string, fn: () => Promise<T>): Promise<T> {
  try { return await fn(); } catch (e) {
    if (e && typeof e === "object" && "digest" in e && String((e as { digest: string }).digest).startsWith("NEXT_REDIRECT")) throw e;
    return fail(to, (e as Error).message);
  }
}
