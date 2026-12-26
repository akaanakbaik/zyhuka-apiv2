// Pulls the whole Kaai Code Snippet library (kaai.my.id) into our own catalog:
// paginated index + per-snippet code, normalised for storage and execution.
const UPSTREAM = "https://codes-snippet.kaai.my.id";
const UA = "zyhuka-api/0.2 (+https://api.zyhuka.my.id)";

async function getJson(url, timeoutMs = 15000) {
  const response = await fetch(url, {
    headers: { "user-agent": UA, accept: "application/json" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`Upstream ${response.status} untuk ${url}`);
  return response.json();
}

/** First literal string argument of the snippet's demo call, if any. */
export function extractSampleInput(code) {
  const names = new Set();
  for (const pattern of [
    /\bfunction\s+([A-Za-z_$][\w$]*)\s*\(/g,
    /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:function\b|\()/g,
  ])
    for (const match of code.matchAll(pattern)) names.add(match[1]);
  if (!names.size) return null;
  const call = new RegExp(`\\b(?:${[...names].join("|")})\\s*\\(\\s*(['"\`])([\\s\\S]*?)\\1`);
  const match = code.match(call);
  return match ? match[2] : null;
}

function normalise(detail) {
  const code = String(detail.code || "");
  const tags = Array.isArray(detail.tags) ? detail.tags.filter(Boolean) : [];
  return {
    slug: detail.slug,
    title: detail.title || detail.slug,
    description: detail.description || "",
    language: detail.language || "javascript",
    tags,
    author: detail.authorName || "unknown",
    views: Number(detail.viewCount) || 0,
    copies: Number(detail.copyCount) || 0,
    code,
    sample_input: extractSampleInput(code),
    upstream_updated: detail.updatedAt || null,
  };
}

export async function fetchLibrary({ concurrency = 8, onProgress = () => {} } = {}) {
  const first = await getJson(`${UPSTREAM}/api/snippets?page=1&limit=100`);
  const totalPages = Math.max(1, Number(first.pagination?.totalPages) || 1);
  const list = [...(first.data || [])];
  for (let page = 2; page <= totalPages; page += 1) {
    const next = await getJson(`${UPSTREAM}/api/snippets?page=${page}&limit=100`);
    list.push(...(next.data || []));
  }
  const unique = [...new Map(list.map((item) => [item.slug, item])).values()];
  onProgress(`index ${unique.length} snippet`);

  const snippets = [];
  let cursor = 0;
  const workers = Array.from({ length: Math.min(concurrency, unique.length) }, async () => {
    while (cursor < unique.length) {
      const item = unique[cursor];
      cursor += 1;
      try {
        const detail = await getJson(`${UPSTREAM}/api/snippets/${encodeURIComponent(item.slug)}`);
        snippets.push(normalise({ ...item, ...detail }));
      } catch (error) {
        // Keep the index entry even if the detail call fails; code stays empty.
        snippets.push({ ...normalise(item), code: "", error: error.message });
      }
      if (snippets.length % 25 === 0) onProgress(`${snippets.length}/${unique.length}`);
    }
  });
  await Promise.all(workers);
  onProgress(`${snippets.length} snippet siap`);
  return snippets.sort((a, b) => a.slug.localeCompare(b.slug));
}
