/**
 * Unique-question counting for the full public interface.
 *
 * Only questions asked from the interface served by this Worker count; the
 * small embedded Ramone card on atlas-systems.uk is a different Origin and is
 * excluded. A question is normalised (case, spacing, trailing punctuation)
 * and hashed, so the namespace holds only counts and hashes, never question
 * text. One KV key per unique hash per UTC day (8 day TTL), plus a day counter.
 */

const DEFAULT_INTERFACE_ORIGIN = "https://ramone.atlas-systems.uk";
const TTL_SECONDS = 8 * 24 * 60 * 60;

export function isInterfaceRequest(request, env) {
  const allowed = (env.INTERFACE_ORIGINS || DEFAULT_INTERFACE_ORIGIN)
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  const origin = request.headers.get("origin") || "";
  return allowed.includes(origin);
}

export function normaliseQuestion(question) {
  return question
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[\s.!?,;:]+$/u, "")
    .trim();
}

/**
 * Record a question. Returns { unique: boolean, count: number } where count
 * is today's number of unique interface questions after this one.
 */
export async function recordInterfaceQuestion(env, question, now = new Date()) {
  const day = now.toISOString().slice(0, 10);
  const hash = await sha256Hex(normaliseQuestion(question));
  const seenKey = `uq:${day}:${hash}`;
  const countKey = `uqc:${day}`;

  const seen = await env.RL.get(seenKey);
  const current = parseInt((await env.RL.get(countKey)) || "0", 10) || 0;
  if (seen) return { unique: false, count: current };

  const next = current + 1;
  await Promise.all([
    env.RL.put(seenKey, "1", { expirationTtl: TTL_SECONDS }),
    env.RL.put(countKey, String(next), { expirationTtl: TTL_SECONDS }),
  ]);
  return { unique: true, count: next };
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 16);
}
