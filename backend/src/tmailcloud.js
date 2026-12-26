// Scraper TMailCloud (JH a.k.a Dhika / Fiony Bot). Isi scraper dipertahankan apa adanya.
// Wrapper hanya meneruskan mode, target, dan extra lalu mengurai JSON hasilnya.
export async function tmailcloudScraper(mode, target, extra) {
  const raw = await (async () => {
async function JHTMCloud(mode, target, extra) {
  const axios = (await import('axios')).default;
  const crypto = await import('crypto');
  const baseRes = { status: true, author_skrep: 'JH a.k.a Dhika', kesayangan: 'Fiony Alveria♡', data: {} };

/*
- HARGAI WOY JANGAN DIHAPUS!
- Skrep by *JH a.k.a DHIKA - FIONY BOT*
- Credits to all Fiony's Bot Admin. 
- Maaf kalo kurang maksimal atau berantakan
- Hasil gabut saja xixixi. 
*/

  const pick = (...vals) => {
    for (let i = 0; i < vals.length; i++) {
      const v = vals[i];
      if (v !== undefined ? (v !== null ? (v !== '' ? true : (v === 0 ? true : (v === false ? true : false))) : false) : false) return v;
    }
    return '';
  };

  const BASE_URL = 'https://tmailcloud.my.id';
  const DOMAIN_LIST = ['tmailcloud.my.id', 'tmailcloud.biz.id', 'e-bisnis.my.id', 'bussiness.biz.id'];

  const jantung = {
    'accept': '*/*',
    'accept-language': 'id-ID,id;q=0.9',
    'priority': 'u=1, i',
    'sec-ch-ua': '"Chromium";v="147", "Not.A/Brand";v="8"',
    'sec-ch-ua-mobile': '?1',
    'sec-ch-ua-platform': '"Android"',
    'sec-fetch-dest': 'empty',
    'sec-fetch-mode': 'cors',
    'sec-fetch-site': 'same-origin',
    'referrer': `${BASE_URL}/`
  };

  const cleanBodyHtml = (htmlStr) => {
    const noTags = htmlStr.replace(/<[^>]*>/g, '');
    const noNewline = noTags.replace(/\n/g, ' ');
    return noNewline.trim();
  };

  try {
    const cleanMode = pick(mode, '').toLowerCase();
    if (cleanMode === '') throw new Error('Mode tidak boleh kosong (domains, generate, custom, check)');

    if (cleanMode === 'domains') {
      baseRes.data.mode = 'domains';
      baseRes.data.total = DOMAIN_LIST.length;
      baseRes.data.domains = DOMAIN_LIST;

    } else if (cleanMode === 'generate' ? true : (cleanMode === 'custom' ? true : false)) {
      const isCustom = cleanMode === 'custom' ? true : false;
      let fUser = '';
      let fDom = '';

      if (isCustom) {
        const rawUname = pick(target, '');
        const rawDom = pick(extra, '');
        if (rawUname === '') throw new Error('Username tidak boleh kosong buat mode custom lek');
        if (rawDom === '') throw new Error('Domain tidak boleh kosong buat mode custom lek');
        
        const cleanDom = rawDom.replace('@', '');
        let domValid = false;
        for (let i = 0; i < DOMAIN_LIST.length; i++) {
          if (DOMAIN_LIST[i] === cleanDom) { domValid = true; break; }
        }
        if (domValid === false) throw new Error(`Domain "${cleanDom}" ga ada di list TMailCloud lek`);
        
        fUser = rawUname;
        fDom = cleanDom;
      } else {
        const randBuf = crypto.randomBytes(6);
        fUser = 'JHFiony.' + randBuf.toString('hex');
        
        const randIdx = Math.floor(Math.random() * DOMAIN_LIST.length);
        fDom = DOMAIN_LIST[randIdx];
      }

      const pHead = {};
      const keys = Object.keys(jantung);
      for (let i = 0; i < keys.length; i++) pHead[keys[i]] = jantung[keys[i]];
      pHead['content-type'] = 'application/json';
      pHead['referrer'] = `${BASE_URL}/${fUser}@${fDom}`;

      const pBody = { domain: fDom, username: fUser };
      
      const { data: resData, status: resStat } = await axios.post(`${BASE_URL}/api/email/generate`, pBody, { headers: pHead, validateStatus: () => true });
      if (resStat >= 400 ? true : !resData) throw new Error(`API HTTP Error ${resStat} saat generate email`);

      const isSuc = resData.success === true ? true : false;
      if (isSuc === false) throw new Error('Gagal nge-generate alamat email dari TMailCloud lek');

      const inboxObj = resData.inbox !== undefined ? (resData.inbox !== null ? resData.inbox : {}) : {};

      baseRes.data.mode = cleanMode;
      baseRes.data.id = pick(inboxObj.id, '');
      baseRes.data.email = pick(resData.email, inboxObj.address, `${fUser}@${fDom}`);
      baseRes.data.username = pick(inboxObj.username, fUser);
      baseRes.data.domain_used = pick(inboxObj.domain, fDom);
      baseRes.data.is_permanent = inboxObj.is_permanent === true ? true : false;

    } else if (cleanMode === 'check') {
      const emailTarget = pick(target, '');
      if (emailTarget === '') throw new Error('Kirim email nya lek buat dicek.');

      const encEmail = encodeURIComponent(emailTarget);
      
      const rHead = {};
      const keys = Object.keys(jantung);
      for (let i = 0; i < keys.length; i++) rHead[keys[i]] = jantung[keys[i]];
      rHead['referrer'] = `${BASE_URL}/${emailTarget}`;

      const { data: resData, status: resStat } = await axios.get(`${BASE_URL}/api/email/inbox/${encEmail}`, { headers: rHead, validateStatus: () => true });
      if (resStat >= 400 ? true : !resData) throw new Error(`API HTTP Error ${resStat} saat narik inbox`);

      const isSuc = resData.success === true ? true : false;
      if (isSuc === false) throw new Error('Gagal narik list inbox dari TMailCloud lek');

      const msgRaw = resData.messages !== undefined ? (Array.isArray(resData.messages) ? resData.messages : []) : [];
      
      baseRes.data.mode = 'check';
      baseRes.data.address = pick(resData.address, emailTarget);
      baseRes.data.inbox_count = pick(resData.count, resData.total, msgRaw.length, 0);

      const msgRes = [];
      for (let i = 0; i < msgRaw.length; i++) {
        const msg = msgRaw[i];
        let bodyT = pick(msg.body_text, '');
        if (bodyT === '') {
          const bodyH = pick(msg.body_html, '');
          if (bodyH !== '') bodyT = cleanBodyHtml(bodyH);
        }
        if (bodyT === '') bodyT = 'No body';
        
        const cleanNoTags = bodyT.replace(/\s{2,}/g, ' ');

        msgRes.push({
          id: pick(msg.id, ''),
          from: pick(msg.sender_name, msg.sender, ''),
          email_from: pick(msg.sender, ''),
          subject: pick(msg.subject, '(No Subject)'),
          body: cleanNoTags.trim(),
          otp_code: pick(msg.verification_code, ''),
          is_read: msg.is_read === true ? true : false,
          date: pick(msg.created_at, 0) > 0 ? new Date(msg.created_at).toLocaleString() : ''
        });
      }
      baseRes.data.emails = msgRes;

    } else {
      throw new Error(`Mode tidak dikenal: ${cleanMode} (pakai: domains, generate, custom, check)`);
    }

    return JSON.stringify(baseRes, null, 2);

  } catch (error) {
    baseRes.status = false;
    baseRes.error = pick(error.message, 'Unknown Error');
    baseRes.data = null;
    return JSON.stringify(baseRes, null, 2);
  }
}
return JHTMCloud(mode, target, extra);
})();
  return JSON.parse(raw);
}
