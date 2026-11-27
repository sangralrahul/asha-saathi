// Optional shared store for hosts that run several copies of the server at once
// (Vercel). It is Upstash Redis, spoken to over its REST API, so there is still no
// npm dependency. Off unless its two variables are set; Docker never needs it.
// Vercel sets KV_REST_API_URL and KV_REST_API_TOKEN when you connect Upstash from
// the project's Storage tab; Upstash's own console calls them UPSTASH_REDIS_REST_*.
const base = (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '').replace(/\/+$/, '');
const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';

export const kvEnabled = Boolean(base && token);

/** Runs Redis commands in one round trip and returns their results in order. */
export async function kv(...commands) {
  const res = await fetch(`${base}/pipeline`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(commands),
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`shared store answered ${res.status}`);
  return (await res.json()).map((r) => {
    if (r.error) throw new Error(r.error);
    return r.result;
  });
}
