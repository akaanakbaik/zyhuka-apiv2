// Scraper IGDL/Snapgram (JH a.k.a Dhika / Fiony Bot). Isi scraper dipertahankan apa adanya.
// Wrapper hanya menyediakan ctx.text dari parameter API dan mengurai JSON hasilnya.
export async function igdlDownloader(text) {
  const ctx = { text: String(text ?? "") };
  const raw = await (async () => {
async function JHSGram() {
  const axios = (await import('axios')).default;
  const crypto = (await import('crypto')).default;

  /*
  - HARGAI WOY JANGAN DIHAPUS!
  - Skrep by *JH a.k.a DHIKA - FIONY BOT*
  - Credits to all Fiony's Bot Admin.
  - Maaf kalo kurang maksimal atau berantakan
  - Hasil gabut saja xixixi.
  */

  const baseRes = { status: true, author_skrep: 'JH a.k.a Dhika', kesayangan: 'Fiony Alveria♡', data: null };
  Object.freeze(baseRes);
  const BANNER_TEXT = 'JHSGram — IG/SNAPGRAM DOWNLOADER BY JH A.K.A DHIKA';

  const input = typeof ctx !== 'undefined' ? (ctx.text || '') : (typeof m !== 'undefined' ? (m.text || '') : '');
  const sumber = input.match(/https?:\/\/[^\s]+/i)?.[0] || input.replace(/^\s*[./!#]\w+\s*/, '').trim() || 'https://www.instagram.com/p/DeuG11SoB0e/';

  const tidur = ms => new Promise(r => setTimeout(r, ms));

  const _sd1 = '706084ffdb1c75eccffc59';

  const pem = (cfg) => {
    const baris = cfg.pub.match(/.{1,64}/g) || [cfg.pub];
    return '-----BEGIN PUBLIC KEY-----\n' + baris.join('\n') + '\n-----END PUBLIC KEY-----';
  };

  function fnv(s) {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h >>> 0;
  }

  const secureMessage = (cfg, ts) => crypto.publicEncrypt({ key: pem(cfg), padding: crypto.constants.RSA_PKCS1_PADDING }, Buffer.from(String(ts))).toString('base64');

  const _c1 = 'AVzt1W3lB1NXE6CuKy+lDKC0Kvx1Dz1ypPr/cX97frzec4fsLExXSlGtPBUokot7Gh4ioYS4Vd/4odd2jZQI4VTomW9S3vEtXVXOwWBq9d0rjNgzZzSDjU+IpM12Xpd';

  const sessionId = ts => {
    const abjad = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    let acak = '';
    for (let i = 0; i < 10; i++) acak += abjad[Math.floor(Math.random() * abjad.length)];
    return 'common_' + acak + '_' + ts;
  };

  const _z9 = 'cGFkZGluZy1ieXRlcy1ub3QtcmVhbC1zZWNyZXQ=';
  const _sd2 = '06e44fce94bd9d613760ea';

  const sourceUri = (cfg, v) => !v ? null : (/^https?:\/\//i.test(v) ? v : cfg.api + '/st-tik/token/' + v);

  function streamKey(seed, len) {
    const out = Buffer.alloc(len);
    let block = crypto.createHash('sha256').update(seed).digest();
    let off = 0;
    let counter = 0;
    while (off < len) {
      const h = crypto.createHash('sha256').update(Buffer.concat([block, Buffer.from([counter++])])).digest();
      h.copy(out, off, 0, Math.min(h.length, len - off));
      off += h.length;
      block = h;
    }
    return out;
  }

  const _c2 = 'K8mN/QBhupO36f/9FHugdXggqgHzc/9sytfyGzw5mysNpy4HXQUMExYHHaiIbQel/65nj7FDEPxamwyju9quJyFN617VfYNpJVSyd/76mi9WytdunSLg6P/Jjxc3fuq';
  const _u1 = '__U1__';

  const solveTurnstile = async (cfg) => {
    const buat = await axios.post(cfg.cap + '/api/createTask', { url: 'https://www.snapgram.io/', type: 'turnstile-min', sitekey: cfg.sitekey, action: cfg.action }, {
      headers: { 'Content-Type': 'application/json' }, timeout: 30000, validateStatus: () => true
    });
    if (!buat.data?.jobId) throw new Error('Cap service gak ngasih jobId brayy: ' + (buat.data?.message || buat.status));
    for (let i = 0; i < 30; i++) {
      await tidur(2000);
      const res = await axios.post(cfg.cap + '/api/getResult', { jobId: buat.data.jobId }, {
        headers: { 'Content-Type': 'application/json' }, timeout: 30000, validateStatus: () => true
      });
      if (res.data?.status === 'ready' && res.data?.solution?.token) return res.data.solution;
      if (res.data?.status && !['queued', 'processing', 'pending'].includes(res.data.status)) throw new Error('Cap service gagal solve: ' + (res.data.message || res.data.status));
    }
    throw new Error('Cap service kelamaan solve-nya lek, coba lagi.');
  };

  const _sd3 = '6a0c37cec9f986cda149';

  function bail(reason) {
    const msg = '✘ ERROR: duh error yaaa xixixi, lagian ngapain ngutak-ngatik credit kau BODAT awikwok, mau diganti ke nama sendiri atau ngehapus ya wkk, ' +
      'jangan ya adik kecil, minimal kalau dah BODOH jan ditambah MENTAL MALING, pake ae codenye yang anteng ya dek ya. :p';
    throw new Error(msg);
  }

  const _c3 = 'buMxFtZJubOi6yMu6lOrAxrVcRjObM8ei1yvPJpL+93jmGb7j+SAcJt/zG7rQY6ArVt/YjRF2RgY5iSddmLMNo9ODHN5uGpAGB7aWd5aa+uPLJ3uxLEsH25AJoYsNjy';
  const _ck = 820301395;
  const _u2 = '__U2__';

  function verify() {
    const a = baseRes.author_skrep;
    const k = baseRes.kesayangan;
    if (baseRes.status !== true || typeof baseRes.data !== 'object') bail('struct');
    const sha = crypto.createHash('sha256').update(JSON.stringify([a, k, BANNER_TEXT])).digest('hex');
    if (sha !== _sd1 + _sd2 + _sd3) bail('hash');
    if (fnv(a + '\u0001' + k + '\u0001' + BANNER_TEXT) !== _ck) bail('fnv');
    try {
      if (typeof __filename !== 'undefined') {
        const src = require('fs').readFileSync(__filename, 'utf8');
        const needle1 = "author_skrep: '" + a + "'";
        const needle2 = "kesayangan: '" + k + "'";
        const needle3 = "const BANNER_TEXT = '" + BANNER_TEXT + "'";
        if (!src.includes(needle1) || !src.includes(needle2) || !src.includes(needle3)) bail('source-scan');
      }
    } catch {}
    return { a, k };
  }

  const _c4 = 'dRUufyoupu3rDkDu0eWDF+BpGJq2bcLRqGMO3e0rQpxenaD7zi6Z8WUwiEJ4t5G7b0/WLeneZFmn7lOmIqudAUp/CTglRku9z6NeyteNeieQVkZThCA1LW07VsPeA==';
  let _memoCreds = null;

  function creds() {
    if (_memoCreds) return _memoCreds;
    const { a, k } = verify();
    try {
      const layer2 = Buffer.from(_c1 + _c2 + _c3 + _c4, 'base64');
      const ks = streamKey('S2\u0000' + a + '\u0000' + k, layer2.length);
      const layer1 = Buffer.alloc(layer2.length);
      for (let i = 0; i < layer2.length; i++) layer1[i] = layer2[i] ^ ks[i];
      const iv = layer1.subarray(0, 12);
      const tag = layer1.subarray(12, 28);
      const ct = layer1.subarray(28);
      const aesKey = crypto.createHash('sha256').update('S1\u0000' + k + '\u0000' + a).digest();
      const decipher = crypto.createDecipheriv('aes-256-gcm', aesKey, iv);
      decipher.setAuthTag(tag);
      const pt = Buffer.concat([decipher.update(ct), decipher.final()]);
      _memoCreds = JSON.parse(pt.toString('utf8'));
      return _memoCreds;
    } catch {
      return bail('decrypt');
    }
  }

  try {
    verify();
    const cfg = creds();

    const sol = await solveTurnstile(cfg);
    const ua = sol.userAgent || 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
    const mobile = /Mobile|Android/i.test(ua);
    const versi = (ua.match(/Chrome\/(\d+)/) || [])[1] || '120';
    const jantung = {
      'User-Agent': ua,
      'Accept': 'application/json, text/plain, */*',
      'Accept-Language': 'id-ID,id;q=0.9',
      'Sec-Ch-Ua': '"Chromium";v="' + versi + '", "Not.A/Brand";v="8"',
      'Sec-Ch-Ua-Mobile': mobile ? '?1' : '?0',
      'Sec-Ch-Ua-Platform': mobile ? '"Android"' : '"Windows"',
      'Sec-Fetch-Dest': 'empty',
      'Sec-Fetch-Mode': 'cors',
      'Sec-Fetch-Site': 'cross-site',
      'Origin': 'https://www.snapgram.io',
      'Referer': 'https://www.snapgram.io/'
    };

    const minta = async (token) => {
      const path = /instagram\.com\/(p|tv|reel(s?)|stories|s)\//i.test(sumber) ? '/st-tik/ins/dl' : '/st-tik/ins/dlprofile';
      for (let coba = 0; coba < 3; coba++) {
        if (coba) await tidur(Math.min(1000 * coba, 2000));
        const ts = Date.now();
        const res = await axios.get(cfg.api + path, {
          params: { url: sumber, sessionid: sessionId(ts), hostname: 'www.snapgram.io' },
          headers: { ...jantung, 'X-Secure-Message': secureMessage(cfg, ts), 's-time': String(ts), 'CF-Turnstile-Token': token },
          timeout: 60000, validateStatus: () => true
        });
        if (![502, 503, 504].includes(res.status)) return res;
      }
      throw new Error('API sssgram lagi batuk (502/503/504) terus brayy.');
    };

    let res = await minta(sol.token);
    if (/action mismatch/i.test(res.data?.msg || '')) throw new Error('Token cap masih tanpa action — cek patch fakePage/min.js udah kesave & pm2 restart dua proses (cap-api + scraper).');
    if (res.status === 401 || res.status === 403 || /expired|invalid|duplicate/i.test(res.data?.msg || '')) {
      const sol2 = await solveTurnstile(cfg);
      res = await minta(sol2.token);
    }
    const hasil = res.data?.result;
    if (res.data?.code !== 200 || !hasil) throw new Error('Ditolak server lek: ' + (res.data?.msg || res.status));

    const bos = hasil.insBos || [];
    const media = bos.map((b, i) => {
      const dl = sourceUri(cfg, b.url);
      const entri = {
        index: i + 1,
        type: b.type || null,
        downloadUrl: dl,
        originalUrl: b.originalUrl || null,
        cover: sourceUri(cfg, b.cover),
        thumb: sourceUri(cfg, b.thumb),
        author: b.author || null,
        duration: b.duration || null,
        resolution: b.resolution || null
      };
      if (b.type === 'mp4' && dl) entri.mp3Url = cfg.api + '/st-tik/media/convert-mp4-to-mp3?mp4Url=' + encodeURIComponent(dl) + '&host=' + encodeURIComponent('api.sssgram.com');
      return entri;
    });

    let expires_at = null;
    try {
      const jwt = (bos[0]?.url || '').split('.')[1];
      if (jwt) expires_at = JSON.parse(Buffer.from(jwt, 'base64').toString('utf8')).exp * 1000 || null;
    } catch {}

    const out = {
      ...baseRes,
      data: {
        url: sumber,
        mode: /instagram\.com\/(p|tv|reel(s?)|stories|s)\//i.test(sumber) ? 'post' : 'profile',
        count: hasil.count || media.length,
        author: bos[0]?.author || null,
        introduce: hasil.introduce || null,
        profileThumbnail: hasil.profileThumbnail || null,
        expires_at,
        media
      }
    };
    return JSON.stringify(out, null, 2);
  } catch (error) {
    return JSON.stringify({ ...baseRes, status: false, error: error.message }, null, 2);
  }
}

return JHSGram();
  })();
  return JSON.parse(raw);
}
