// Scraper YTDL SaveTube (JH a.k.a Dhika / Fiony Bot). Isi scraper dipertahankan apa adanya.
// Wrapper hanya menyediakan ctx.text dari parameter API dan mengurai JSON hasilnya.
export async function ytdlDownloader(text) {
  const ctx = { text: String(text ?? "") };
  const raw = await (async () => {
async function JHYTShort() {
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

  const input = typeof ctx !== 'undefined' ? (ctx.text || '') : (typeof m !== 'undefined' ? (m.text || '') : '');
  const url = input.match(/https?:\/\/[^\s]+/i)?.[0] || 'https://m.youtube.com/watch?v=GbD5yqlj7I8';

  const jantung = {
    'User-Agent': 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.0.0 Mobile Safari/537.36',
    'Accept-Language': 'id-ID,id;q=0.9',
    'Sec-Ch-Ua': '"Chromium";v="147", "Not.A/Brand";v="8"',
    'Sec-Ch-Ua-Mobile': '?1',
    'Sec-Ch-Ua-Platform': '"Android"',
    'Sec-Fetch-Dest': 'empty',
    'Sec-Fetch-Mode': 'cors',
    'Sec-Fetch-Site': 'cross-site',
    'Origin': 'https://ytshortdown.com',
    'Referer': 'https://ytshortdown.com/'
  };

  const bukaRahasia = (b64) => {
    const raw = Buffer.from(String(b64).replace(/\s/g, ''), 'base64');
    if (raw.length < 17) throw new Error('Data enkripsinya kepotong lek, gak bisa didekrip.');
    const decipher = crypto.createDecipheriv('aes-128-cbc', Buffer.from('C5D58EF67A7584E4A29F6C35BBC4EB12', 'hex'), raw.subarray(0, 16));
    return JSON.parse(Buffer.concat([decipher.update(raw.subarray(16)), decipher.final()]).toString('utf8'));
  };

  try {
    if (!/(^|\/\/|\.)(youtube\.com|youtu\.be)\//i.test(url)) throw new Error('Itu bukan link YouTube brayy, kasih link yang bener.');

    const cdnRes = await axios.get('https://media.savetube.vip/api/random-cdn', {
      headers: { ...jantung, 'Accept': '*/*' },
      timeout: 30000,
      validateStatus: () => true
    });
    const cdn = cdnRes.data?.cdn;
    if (!cdn) throw new Error('Gagal dapet CDN dari savetube, coba lagi bentar brayy.');

    const infoRes = await axios.post(`https://${cdn}/v2/info`, { url }, {
      headers: { ...jantung, 'Accept': 'application/json, text/plain, */*', 'Content-Type': 'application/json' },
      timeout: 60000,
      validateStatus: () => true
    });
    if (!infoRes.data?.status || !infoRes.data?.data) throw new Error(infoRes.data?.message || 'Info videonya gak kebaca lek.');

    const meta = bukaRahasia(infoRes.data.data);
    if (!meta?.key) throw new Error('Key videonya gak ketemu, sepertinya struktur savetube berubah lek.');

    const videos = [...new Map((meta.video_formats || []).map(v => [v.height, v])).values()].sort((a, b) => b.height - a.height);
    if (!videos.length) throw new Error('Format videonya kosong brayy, videonya mungkin diprivate, dihapus, atau tidak tersedia pada region server kau.');

    const ambilLink = async (downloadType, quality) => {
      const res = await axios.post(`https://${cdn}/download`, { downloadType, quality, key: meta.key }, {
        headers: { ...jantung, 'Accept': 'application/json, text/plain, */*', 'Content-Type': 'application/json' },
        timeout: 120000,
        validateStatus: () => true
      });
      if (!res.data?.status || !res.data?.data?.downloadUrl) throw new Error(res.data?.message || `Gagal nyiapin link ${downloadType} ${quality} lek.`);
      return res.data.data.downloadUrl;
    };

    const audioQuality = String(meta.audio_formats?.[0]?.quality || 128);
    const [audioUrl, ...videoUrls] = await Promise.all([
      ambilLink('audio', audioQuality).catch(() => null),
      ...videos.map(v => ambilLink('video', String(v.height)).catch(() => null))
    ]);
    if (!audioUrl && videoUrls.every(v => !v)) throw new Error('Semua link gagal diproses server, coba lagi nanti lek.');

    const formats = videos.map((v, i) => ({ height: v.height, quality: v.quality, label: v.label, downloadUrl: videoUrls[i] }));
    const qPick = (input.match(/\b(\d{3,4})p\b/i) || [])[1];
    const pilih = (qPick && formats.find(v => String(v.quality) === qPick)) || formats.find(v => v.height === meta.default_selected) || formats.find(v => v.downloadUrl) || formats[0];

    baseRes.data = {
      id: meta.id,
      url: meta.url,
      title: meta.title,
      titleSlug: meta.titleSlug,
      duration: meta.duration,
      durationLabel: meta.durationLabel,
      thumbnail: meta.thumbnail,
      video: { quality: String(pilih.height), label: pilih.label, downloadUrl: pilih.downloadUrl },
      audio: { quality: audioQuality, label: meta.audio_formats?.[0]?.label || 'MP3', downloadUrl: audioUrl },
      video_formats: formats
    };
    return JSON.stringify(baseRes, null, 2);
  } catch (error) {
    return JSON.stringify({ ...baseRes, status: false, error: error.message }, null, 2);
  }
}

return JHYTShort();
  })();
  return JSON.parse(raw);
}
