// Scraper AllDownloader (JH a.k.a Dhika / Fiony Bot). Isi scraper dipertahankan apa adanya.
// Wrapper hanya menyediakan ctx.text dari parameter API dan mengurai JSON hasilnya.
export async function aioDownloader(text) {
  const ctx = { text: String(text ?? "") };
  const raw = await (async () => {
async function JHAllDown() {
  const axios = (await import('axios')).default;
  const cheerio = await import('cheerio');

  /*
  - HARGAI WOY JANGAN DIHAPUS!
  - Skrep by *JH a.k.a DHIKA - FIONY BOT*
  - Credits to all Fiony's Bot Admin. 
  - Maaf kalo kurang maksimal atau berantakan
  - Hasil gabut saja xixixi. 
  */

  const baseRes = { status: true, author_skrep: 'JH a.k.a Dhika', kesayangan: 'Fiony Alveria♡', data: null };

  const input = typeof ctx !== 'undefined' ? (ctx.text || '') : (typeof m !== 'undefined' ? (m.text || '') : '');
  const url = input.match(/https?:\/\/[^\s]+/i)?.[0] || 'https://m.youtube.com/watch?v=xzMAqu2-k6A';
  const format = /\b(mp3|audio|lagu|musik)\b/i.test(input) ? 'audio' : 'video';
  const ASAL = 'https://alldownloader.us.ci';

  const jantung = {
    'User-Agent': 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.0.0 Mobile Safari/537.36',
    'Accept-Language': 'id-ID,id;q=0.9',
    'Sec-Ch-Ua': '"Chromium";v="147", "Not.A/Brand";v="8"',
    'Sec-Ch-Ua-Mobile': '?1',
    'Sec-Ch-Ua-Platform': '"Android"',
    'Origin': ASAL,
    'Referer': ASAL + '/download'
  };

  const tidur = ms => new Promise(r => setTimeout(r, ms));
  const ukuran = b => !b ? null : b >= 1e9 ? (b / 1e9).toFixed(2) + ' GB' : (b / 1e6).toFixed(1) + ' MB';

  try {
    let html = null, status = null;
    for (let coba = 0; coba < 3; coba++) {
      if (coba) await tidur(2000);
      const res = await axios.post(ASAL + '/download', 'url=' + encodeURIComponent(url) + '&format=' + format, {
        headers: {
          ...jantung,
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
          'Content-Type': 'application/x-www-form-urlencoded',
          'Cache-Control': 'max-age=0',
          'Sec-Fetch-Dest': 'document',
          'Sec-Fetch-Mode': 'navigate',
          'Sec-Fetch-Site': 'same-origin',
          'Sec-Fetch-User': '?1',
          'Upgrade-Insecure-Requests': '1'
        },
        timeout: 60000, validateStatus: () => true
      });
      status = res.status;
      if (res.status === 200 && typeof res.data === 'string') { html = res.data; break; }
      if (![502, 503, 504].includes(res.status)) break;
    }
    if (!html) throw new Error('Server alldownloader balas ' + status + ' brayy (502 = backend mereka lagi rewel buat platform itu), coba lagi nanti.');

    const $ = cheerio.load(html);
    const caption = $('#captionText').first().text().trim() || null;
    const kartu = $('.result-card').toArray();
    if (!kartu.length) {
      const err = (html.match(/(?:Failed|Error|Invalid|Unsupported|not supported|Unable|Gagal)[^<]{0,140}/i) || [])[0];
      throw new Error('Gak ada hasil download brayy' + (err ? ': ' + err.trim() : ' (link gak didukung / diprivate).'));
    }

    const media = [];
    for (const el of kartu.slice(0, 12)) {
      const $c = $(el);
      let file = $c.find('a[href^="/file/"]').first().attr('href') || null;
      if (!file) {
        const oc = $c.find('[onclick*="forceDownload"]').first().attr('onclick') || '';
        file = (oc.match(/forceDownload\('([^']+)'/) || [])[1] || null;
      }
      const previewSrc = $c.find('source').first().attr('src') || $c.find('audio').first().attr('src') || $c.find('img').first().attr('src') || null;
      if (!file && previewSrc && previewSrc.includes('/proxy?url=')) {
        file = decodeURIComponent(previewSrc.split('/proxy?url=')[1]);
      }
      if (!file) continue;
      const kind = $c.find('video').length ? 'video' : $c.find('audio').length ? 'audio' : $c.find('img').length ? 'image' : null;
      const downloadUrl = new URL(file, ASAL).href;
      const previewUrl = previewSrc ? new URL(previewSrc, ASAL).href : null;

      let ctype = null, filename = null, size = null;
      try {
        const cek = await axios.get(downloadUrl, {
          headers: { ...jantung, 'Range': 'bytes=0-0', 'Sec-Fetch-Dest': 'document', 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Site': 'same-origin' },
          responseType: 'stream', timeout: 20000, validateStatus: () => true
        });
        ctype = cek.headers['content-type'] || null;
        const disp = cek.headers['content-disposition'] || '';
        const star = disp.match(/filename\*=UTF-8''([^;]+)/i);
        const biasa = disp.match(/filename="?([^";]+)"?/i);
        filename = star ? decodeURIComponent(star[1]) : (biasa ? biasa[1] : null);
        const cr = cek.headers['content-range'] || '';
        size = Number((cr.match(/\/(\d+)$/) || [])[1] || cek.headers['content-length'] || 0) || null;
        if (cek.data && cek.data.destroy) cek.data.destroy();
      } catch {}

      media.push({
        index: media.length + 1,
        type: ctype ? (ctype.startsWith('video') ? 'video' : ctype.startsWith('audio') ? 'audio' : ctype.startsWith('image') ? 'image' : kind) : kind,
        filename,
        size_bytes: size,
        size_label: ukuran(size),
        downloadUrl,
        previewUrl
      });
    }
    if (!media.length) throw new Error('Kartu hasil ada tapi link file-nye gak kebaca lek, struktur HTML-nye mungkin berubah.');

    baseRes.data = {
      url,
      format,
      caption,
      count: media.length,
      sumber: 'alldownloader',
      media
    };
    return JSON.stringify(baseRes, null, 2);
  } catch (error) {
    return JSON.stringify({ ...baseRes, status: false, error: error.message }, null, 2);
  }
}

return JHAllDown();
  })();
  return JSON.parse(raw);
}
