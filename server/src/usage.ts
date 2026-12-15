// Monthly photo-check allowance per phone, stored in Cloudflare KV.
// One "check" = one whole-photo look (overview). Close-ups and spread marks for the same
// photo are part of that check. Pro status comes from RevenueCat when it is set up.

export interface KV {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
}

export interface UsageEnv {
  /** KV namespace binding. Without it, nothing is counted (handy for first tests). */
  USAGE?: KV;
  FREE_LIMIT?: string;
  PRO_LIMIT?: string;
  /** Allowance shared by old app builds that send no user id. */
  LEGACY_LIMIT?: string;
  /** RevenueCat secret API key (starts sk_). When set, subscribers get PRO_LIMIT. */
  REVENUECAT_SECRET?: string;
  /** RevenueCat entitlement id that means Pro. */
  PRO_ENTITLEMENT?: string;
}

export interface Usage { used: number; limit: number; plan: 'free' | 'pro' | 'legacy' | 'unmetered'; month: string }

const num = (v: string | undefined, d: number) => (v && /^\d+$/.test(v) ? Number(v) : d);
export const monthOf = (now: Date) => now.toISOString().slice(0, 7);

/** The phone's anonymous id from x-fieldcheck-user, or 'legacy' for builds that don't send one. */
export function userOf(req: Request): string {
  const u = req.headers.get('x-fieldcheck-user') ?? '';
  return /^[A-Za-z0-9_-]{8,64}$/.test(u) ? u : 'legacy';
}

export async function isPro(env: UsageEnv, user: string, fetchImpl: typeof fetch, now = new Date()): Promise<boolean> {
  if (user === 'legacy' || !env.USAGE) return false;
  if ((await env.USAGE.get(`grant:${user}`)) === '1') return true; // manual grant for testers
  if (!env.REVENUECAT_SECRET) return false;
  const cached = await env.USAGE.get(`pro:${user}`);
  if (cached !== null) return cached === '1';
  let pro = false;
  try {
    const r = await fetchImpl(`https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(user)}`, {
      headers: { authorization: `Bearer ${env.REVENUECAT_SECRET}` },
    });
    if (r.ok) {
      const body = (await r.json()) as { subscriber?: { entitlements?: Record<string, { expires_date?: string | null }> } };
      const ent = body.subscriber?.entitlements?.[env.PRO_ENTITLEMENT || 'pro'];
      pro = !!ent && (ent.expires_date == null || Date.parse(ent.expires_date) > now.getTime());
    }
  } catch { /* RevenueCat unreachable: treat as free this time, don't cache */ return false; }
  await env.USAGE.put(`pro:${user}`, pro ? '1' : '0', { expirationTtl: 3600 });
  return pro;
}

export async function getUsage(env: UsageEnv, user: string, fetchImpl: typeof fetch, now = new Date()): Promise<Usage> {
  const month = monthOf(now);
  if (!env.USAGE) return { used: 0, limit: Number.MAX_SAFE_INTEGER, plan: 'unmetered', month };
  const used = Number((await env.USAGE.get(`n:${user}:${month}`)) ?? 0) || 0;
  if (user === 'legacy') return { used, limit: num(env.LEGACY_LIMIT, 200), plan: 'legacy', month };
  const pro = await isPro(env, user, fetchImpl, now);
  return { used, limit: pro ? num(env.PRO_LIMIT, 300) : num(env.FREE_LIMIT, 20), plan: pro ? 'pro' : 'free', month };
}

export async function countCheck(env: UsageEnv, user: string, now = new Date()): Promise<void> {
  if (!env.USAGE) return;
  const key = `n:${user}:${monthOf(now)}`;
  const used = Number((await env.USAGE.get(key)) ?? 0) || 0;
  // Kept ~40 days, then KV drops it on its own.
  await env.USAGE.put(key, String(used + 1), { expirationTtl: 40 * 24 * 3600 });
}
