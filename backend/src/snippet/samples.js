// Builds a sensible, ready-to-run example for every community endpoint so the
// playground never opens with empty parameters. Values come from the author's
// demo call when available, then from slug/tag heuristics and a few overrides.
const YOUTUBE = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
const IMAGE_URL = "https://picsum.photos/seed/zyhuka/800/600";

const OVERRIDES = {
  "carbon-screenshot-code-carbon-now-sh": "<h1>Halo Zyhuka</h1>",
  "html-to-img": "<h1>Halo Zyhuka</h1>",
  web2apk: "https://example.com",
  mathgpt: "2 + 2 = ?",
  "acode-plugin": "python",
  android1: "whatsapp",
  apkpure: "whatsapp",
  "ba-character": "shiroko",
  "blue-archive-char-database": "shiroko",
  genius: "bohemian rhapsody",
  cookpad: "nasi goreng",
  komikindo: "one piece",
  mobinime: "naruto",
  animelovers: "naruto",
  "animelovers-v3": "naruto",
  nakanimendo: "naruto",
  "my-anime-list": "naruto",
  kbbi: "rumah",
  stickerly: "cat",
  spotdown: "Shape of You",
  "aaplmusic-downloader": "https://music.apple.com/us/album/who-cares/1606962225",
  "applemusic-search": "Shape of You",
  tokviewer: "tiktok",
  "cek-data-profile-akun-ff": "123456789",
  "cek-rekening-cekrekening-id": "1234567890",
  "temporary-gmail": "zyhuka",
  akunlama: "zyhuka",
  "username-generator": "zyhuka",
  ondoku: "Halo, ini contoh suara dari Zyhuka.",
  unaimytext: "Halo, ini contoh teks yang perlu dibuat lebih alami.",
  writecream: "kucing astronot",
  "z-ai": "Halo, apa kabar?",
  "openai-proxy": "Halo, apa kabar?",
  llamacoder: "website hello world sederhana",
  "webtopromt-repotopromt-gitreverse": "portofolio minimalis dengan tailwind",
  "get-pp-whatsapp": "6281234567890",
  "get-recaptcha-sitekey": "https://example.com",
  "get-cf-sitekey": "https://example.com",
  "cloudflare-turnstile-sitekey": "https://example.com",
  "en-ephoto360-com": "https://picsum.photos/seed/zyhuka/800/600",
  "nik-parser": "3201011708950001",
  savetik: "https://www.tiktok.com/@tiktok/video/7106594312292453675",
  smartlnks: "https://example.com",
  "alight-motion":
    "https://alightcreative.com/am/share/u/RsfkC8TAxpVcTxPTdlFaC7Y9AFq2/p/U4xccZ37om-45162df0719976ec",
};

const FILE_SAMPLES = {
  "qr-code-scanner": { url: "/samples/qr.png", name: "qrcode.png", mime: "image/png" },
  "image-2-ascii": { url: "/samples/photo.jpg", name: "photo.jpg", mime: "image/jpeg" },
  "screenshot-to-code": { url: "/samples/photo.jpg", name: "photo.jpg", mime: "image/jpeg" },
  "img-2-ghibli-and-anime": { url: "/samples/portrait.png", name: "portrait.png", mime: "image/png" },
  "img-2-ghibli-hf": { url: "/samples/portrait.png", name: "portrait.png", mime: "image/png" },
  "nsfw-checker": { url: "/samples/portrait.png", name: "portrait.png", mime: "image/png" },
  saucenao: { url: "/samples/photo.jpg", name: "photo.jpg", mime: "image/jpeg" },
  "trace-moe": { url: "/samples/photo.jpg", name: "photo.jpg", mime: "image/jpeg" },
  "waifu-tagger": { url: "/samples/portrait.png", name: "portrait.png", mime: "image/png" },
  "audio-transcription": { url: "/samples/audio.mp3", name: "audio.mp3", mime: "audio/mpeg" },
  "aidictation-transcribe": { url: "/samples/audio.mp3", name: "audio.mp3", mime: "audio/mpeg" },
  "translator-audio": { url: "/samples/audio.mp3", name: "audio.mp3", mime: "audio/mpeg" },
  "music-finder": { url: "/samples/audio.mp3", name: "audio.mp3", mime: "audio/mpeg" },
  "voice-changer-hololiveid": { url: "/samples/audio.mp3", name: "audio.mp3", mime: "audio/mpeg" },
};

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Split the arguments of a call whose "(" starts at index. */
function parseCall(code, start) {
  const args = [];
  let current = "";
  let depth = 1;
  let quote = "";
  for (let i = start; i < code.length; i += 1) {
    const char = code[i];
    if (quote) {
      current += char;
      if (char === quote && code[i - 1] !== "\\") quote = "";
      continue;
    }
    if (char === '"' || char === "'" || char === "`") {
      quote = char;
      current += char;
      continue;
    }
    if (char === "(" || char === "[" || char === "{") depth += 1;
    if (char === ")" || char === "]" || char === "}") {
      depth -= 1;
      if (depth === 0) {
        if (current.trim()) args.push(current.trim());
        return args;
      }
    }
    if (char === "," && depth === 1) {
      args.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }
  return [];
}

function literalValue(raw) {
  if (!raw) return null;
  const text = raw.trim();
  const quoted = text.match(/^(['"`])([\s\S]*)\1$/);
  if (quoted) {
    const value = quoted[2].replace(/\\n/g, "\n").replace(/\\t/g, "\t").replace(/\\(['"`\\])/g, "$1");
    return value.trim() ? value : null;
  }
  if (/^-?\d+(\.\d+)?$/.test(text) || text === "true" || text === "false") return text;
  return null;
}

/** Literal arguments from the first real call to one of the snippet's functions. */
export function demoArguments(code) {
  const names = new Set();
  for (const pattern of [
    /\bfunction\s+([A-Za-z_$][\w$]*)\s*\(/g,
    /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:function\b|\()/g,
  ])
    for (const match of code.matchAll(pattern)) names.add(match[1]);
  for (const name of names) {
    const call = new RegExp(`\\b${escapeRegExp(name)}\\s*\\(`, "g");
    let match;
    while ((match = call.exec(code))) {
      const before = code.slice(Math.max(0, match.index - 20), match.index);
      if (/\bfunction\s*$/.test(before)) continue;
      const raw = parseCall(code, match.index + match[0].length);
      const values = raw.map(literalValue);
      if (values[0] != null) return values;
    }
  }
  return [];
}

const USABLE_SAMPLE =
  /^(?!\.{1,3}$|#+$|x{3,}$|your[_-]?|example$|test$|placeholder$|null$|undefined$).{2,}/i;

function cleanSample(value) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text || text.length > 3900 || !USABLE_SAMPLE.test(text)) return "";
  if (/\$\{|^ai_df:|nonce|secret_key/i.test(text)) return "";
  if (/^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)/i.test(text)) return "";
  return text;
}

function inferInput(item) {
  const slug = String(item.slug || "").toLowerCase();
  const tags = (item.tags || []).join(" ").toLowerCase();
  const title = String(item.title || "").toLowerCase();
  const description = String(item.description || "").split("Imported with permission")[0].toLowerCase();
  const hay = `${slug} ${title} ${description} ${tags}`;

  if (OVERRIDES[slug]) return OVERRIDES[slug];
  if (/qr/.test(slug)) return "https://zyhuka.my.id";
  if (/translate|translat/.test(hay)) return "Halo dunia";
  if (/kbbi|kamus|definisi/.test(hay)) return "rumah";
  if (/cuaca|weather|prakiraan/.test(hay)) return "Jakarta";
  if (/lagu|music|song|spotify|lyric|apple.?music/.test(hay)) return "Shape of You";
  if (/anime|manga|komik|manhwa|webtoon/.test(hay)) return "one piece";
  if (/resep|cook|food|masak/.test(hay)) return "nasi goreng";
  if (/quran|surah|ayat|islami/.test(hay)) return "1:1";
  if (/github|repository|repo\b/.test(hay)) return "https://github.com/microsoft/vscode";
  if (/npm|package/.test(hay)) return "express";
  if (/domain|whois|dns/.test(hay)) return "example.com";
  if (/\bip\b|ip address|geoip/.test(hay)) return "8.8.8.8";
  if (/phone|nomor|telepon|whatsapp/.test(hay)) return "081234567890";
  if (/email|mail/.test(hay)) return "halo@example.com";
  if (/image|gambar|foto|photo|wallpaper/.test(hay)) return IMAGE_URL;
  if (/ai\b|chat|gpt|gemini|copilot|prompt|humanize|chatbot|tanya|jawab/.test(hay))
    return "Halo! Apa kabar?";
  if (/downloader|download|unduh|\bdl\b|shorturl|shorten|shortener|bypass|terabox/.test(hay))
    return YOUTUBE;
  if (/stalk|username|profil|profile|tiktok|instagram|twitter/.test(hay)) return "instagram";
  if (/search|cari|scrape|katalog|catalog|browse/.test(hay)) return "zyhuka";
  return "zyhuka";
}

function fileSample(item, code, needsFile) {
  if (!needsFile) return null;
  if (FILE_SAMPLES[item.slug]) return FILE_SAMPLES[item.slug];
  const slug = String(item.slug || "").toLowerCase();
  if (/qr/.test(slug)) return FILE_SAMPLES["qr-code-scanner"];
  if (/audio|transcri|voice|speech|music|lagu/.test(slug))
    return { url: "/samples/audio.mp3", name: "audio.mp3", mime: "audio/mpeg" };
  if (/video|film|movie/.test(slug))
    return { url: "/samples/video.mp4", name: "video.mp4", mime: "video/mp4" };
  if (/pdf/.test(slug))
    return { url: "/samples/sample.pdf", name: "sample.pdf", mime: "application/pdf" };

  const first = String(code || "").match(
    /['"`][^'"`]+\.(png|jpe?g|webp|gif|bmp|mp3|mp4|wav|ogg|m4a|webm|pdf)['"`]/i,
  );
  const ext = first ? first[1].toLowerCase() : "jpg";
  if (["mp3", "wav", "ogg", "m4a"].includes(ext))
    return { url: "/samples/audio.mp3", name: `audio.${ext}`, mime: "audio/mpeg" };
  if (["mp4", "webm"].includes(ext))
    return { url: "/samples/video.mp4", name: `video.${ext}`, mime: "video/mp4" };
  if (ext === "pdf") return { url: "/samples/sample.pdf", name: "sample.pdf", mime: "application/pdf" };
  if (/face|portrait|ghibli|anime|sticker|upscal|nsfw|waifu/.test(slug))
    return { url: "/samples/portrait.png", name: "portrait.png", mime: "image/png" };
  return { url: "/samples/photo.jpg", name: "photo.jpg", mime: "image/jpeg" };
}

export function sampleFor(item, needsFile = false) {
  const code = String(item.code || "");
  const demo = demoArguments(code);
  const authored = cleanSample(item.sample_input);
  const input =
    OVERRIDES[item.slug] || authored || cleanSample(demo[0]) || inferInput(item);
  const args = demo
    .slice(1)
    .map((value) => (value == null ? "" : String(value).trim()))
    .filter(
      (value) =>
        value.length > 0 &&
        value.length <= 300 &&
        !/\$\{|\burl\(|:first|\.info|^[.#][\w-]|^[<{[\]]/.test(value),
    )
    .slice(0, 8);
  return { input, args, file: fileSample(item, code, needsFile) };
}
