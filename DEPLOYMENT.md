# Deployment produksi

Status: **live**. Tidak ada commit/push pada sesi ini; source hanya ada di working tree VPS.

| Bagian | Alamat | Host |
| --- | --- | --- |
| Frontend | https://app.zyhuka.my.id | Vercel, project `zyhuka-apiv2` |
| Frontend (alias) | https://zyhuka-apiv2.vercel.app | Vercel |
| API | https://api.zyhuka.my.id | VPS 192.53.168.36 |
| API (alias) | https://zyhukav2.akaa.dev | VPS 192.53.168.36 |
| WebSocket | wss://api.zyhuka.my.id/ws | VPS |
| Monitor | https://app.zyhuka.my.id/monitor | Vercel |

Domain apex `zyhuka.my.id` sengaja tidak dipindahkan: masih terpasang di project Vercel lain (`startup-tes`).

## Arsitektur

```
Browser ──TLS──> Cloudflare (proxy, SSL Full strict, cache bypass untuk API)
   │                    │
   ├─ app.zyhuka.my.id ─┴─> Vercel (static dist, DNS-only)
   └─ api.zyhuka.my.id ───> nginx 1.24 (VPS) ──> 127.0.0.1:3100
                                                   └─ Docker: Fastify 5
                                                        ├─ PostgreSQL 17 (data + request_events)
                                                        └─ Redis 7 (cache event terbaru)
```

Container (project Compose `zyhuka-api-v2`, di `backend/`):

- `zyhuka-api-v2-api-1` — Fastify, hanya bind ke `127.0.0.1:3100`, `read_only`, `cap_drop: ALL`.
- `zyhuka-api-v2-db-1` — PostgreSQL 17, network `internal` tanpa akses keluar.
- `zyhuka-api-v2-redis-1` — Redis 7, `maxmemory 128mb`, `allkeys-lru`, hanya di network internal.

Layanan VPS lain (Pterodactyl, gate-ptero, mail, MariaDB, Redis sistem) tidak diubah.

## Pustaka snippet komunitas

Seluruh 301 snippet dari `https://codes-snippet.kaai.my.id` disajikan sebagai API sendiri:

| Endpoint | Fungsi |
| --- | --- |
| `GET /api/snippets` | katalog ( `q`, `tag`, `language`, `page`, `limit`, `sort` ) |
| `GET /api/snippets/stats` | jumlah snippet, tag, dan statistik runtime |
| `GET /api/{slug}/source` | metadata + kode sumber |
| `GET\|POST /api/{slug}` | menjalankan endpoint komunitas (`input`, `args`); gagal → 422 `success:false` |

- Katalog disinkronkan ke tabel `zyhuka.snippets` saat start dan tiap 24 jam (butuh ±55 detik untuk 301 detail). Snapshot lokal jadi fallback bila upstream mati.
- Eksekusi memakai child process terpisah (`backend/src/snippet/`) dengan `node:vm`, `require` whitelist, guard SSRF (loopback/privat/CGNAT ditolak), `--max-old-space-size=128`, batas konkurensi 3, timeout 25 detik, dan scratch dir `/tmp` per run yang selalu dihapus.
- Snippet berbasis `fs` menulis ke scratch dir; jika hasilnya berupa path file (maks 6 MB) API mengembalikan `data.file.base64`.
- Snippet yang membaca file lokal (gambar/audio) menerima `file` base64 lewat POST: `{"file":{"name":"foto.jpg","data":"<base64>"},"input":"..."}` (maks 5 MB). File ditulis ke setiap path literal yang dibuka snippet (mis. `ex/image.jpg`) di dalam scratch dir run tersebut. Ada 46 endpoint yang ditandai `x-input-file` di OpenAPI; Playground menampilkan kontrol unggah file dan otomatis memakai POST untuk endpoint tersebut.
- Playground mengisi `input` dan `args` otomatis dari `x-sample` di OpenAPI. Untuk endpoint berfile, UI memasang contoh dari `/samples/` (QR, potret, foto, audio, video, PDF) sebagai file base64 dan menampilkannya di kontrol file. Contoh berasal dari demo penulis snippet, lalu dilengkapi heuristik slug/tag dan override untuk endpoint yang membutuhkan format khusus.
- Audit contoh otomatis 15 November 2026: 146 dari 301 endpoint mengembalikan `success:true` memakai contoh tersebut. Sisa 155 gagal di sisi sumber/runtime: 43 diblokir upstream, 21 host tidak terjangkau, 81 error upstream atau modul sandbox, 5 timeout, 4 skrip CLI yang memanggil `process.exit`, 1 butuh buffer gambar internal. Angka ini bukan jaminan ketersediaan pihak ketiga.
- Modul tambahan yang tersedia di runtime: `jsdom`, `crypto-js`, `moment-timezone`, `jimp`, `qrcode-reader`, `mqtt`, `acrcloud`, `cloudscraper`, `bycf-lite`, plus `axios`, `cheerio`, `form-data`, `ws`, `uuid`, `tough-cookie`, dll. `import()` dinamis dialihkan ke `require()` shim.
- Kode kegagalan 422: `SNIPPET_ERROR` (error internal/upstream), `TIMEOUT`, `INPUT_REQUIRED` (parameter wajib/format salah), `INPUT_FILE_REQUIRED` (butuh file), `UPSTREAM_BLOCKED` (403/429/CAPTCHA/Cloudflare), `UPSTREAM_UNREACHABLE` (DNS/TLS/koneksi).
- Rate limit endpoint eksekusi: 30 request/menit/IP (bisa diubah lewat `SNIPPET_RATE_MAX`), global 120/menit/IP. Parameter diambil dari nilai teks di dalam argumen demo; bentuk objek dipertahankan (`{ messages: [...], template: 'creative' }` hanya nilai `content` yang diganti), jadi snippet chat tetap menerima array `messages`. Bila `input` berupa JSON objek/array, payload dipakai utuh sebagai argumen pertama. Tanpa `input`, dipakai `sample_input` dari katalog; bila snippet tidak punya parameter, `input` diabaikan.
- Eksekutor menunggu request yang masih berjalan (idle 250 ms, jendela minimum 1 dtk) sebelum menutup child, sehingga snippet yang mencetak hasil dari `.then()` tetap terekam; kegagalan promise dilaporkan sebagai 422, bukan `result: null`.
- Banyak snippet bergantung pada situs pihak ketiga; kegagalan 403/404/500 dari sumber ditampilkan apa adanya sebagai `success: false`.

Uji massal HTTP terakhir ke 301 endpoint `/api/{slug}` di produksi (input demo): 126 sukses (104 berisi data), 175 gagal dengan alasan asli dari sumber, 0 koneksi terputus. Kegagalan tersisa didominasi situs sumber yang memblokir server (403/429/CAPTCHA), domain mati, dan snippet yang memang butuh file/parameter valid.

## Konfigurasi rahasia

- `backend/.env` (mode 600, gitignored): `DB_ADMIN_PASSWORD`, `DB_APP_PASSWORD`, `REDIS_PASSWORD`.
- `.env-cf` (mode 600, gitignored): token GitHub, Vercel, tiga token Cloudflare, kredensial Turnstile, dan `MIMO_COOKIE` untuk `/api/mimoai`. Tanpa cookie itu endpoint menjawab `503` dengan pesan yang jelas.
- Sertifikat origin Cloudflare: `/etc/ssl/zyhuka/origin.pem` + `origin.key` (valid sampai 2041).

Jangan pernah menempelkan isi file tersebut ke chat, commit, atau log.

## Perintah operasional

```bash
cd /root/api/zyhuka-apiv2/backend
docker compose ps                      # status 3 layanan
docker compose logs --tail 50 api      # log API
docker compose up -d --build api       # deploy ulang backend setelah ubah src
docker compose restart api             # restart tanpa rebuild
curl -fsS https://api.zyhuka.my.id/readyz
```

Frontend (Vercel, dari VPS ini):

```bash
cd /root/api/zyhuka-apiv2
npm run build && vercel deploy --prod --yes --token "$VERCEL_TOKEN"
```

Nginx: `cp ops/nginx-zyhuka.conf /etc/nginx/sites-available/zyhuka-api.conf && nginx -t && systemctl reload nginx`.

Backup: `/usr/local/sbin/zyhuka-backup-db` (cron `/etc/cron.d/zyhuka-backup`, tiap 03:15 UTC, retensi 7 hari, output `/var/backups/zyhuka`). Restore:

```bash
gzip -dc /var/backups/zyhuka/zyhuka-<stamp>.sql.gz | docker exec -i zyhuka-api-v2-db-1 psql -U postgres -d zyhuka
```

## Cloudflare

- DNS: `api.zyhuka.my.id` A → 192.53.168.36 (proxied), `zyhukav2.akaa.dev` A → 192.53.168.36 (proxied), `app.zyhuka.my.id` CNAME → cname.vercel-dns.com (DNS-only, Vercel mengelola TLS-nya).
- SSL mode kedua zona: **Full (strict)**; origin memakai Cloudflare Origin CA.
- Cache rule: host `api.zyhuka.my.id` dan `zyhukav2.akaa.dev` selalu `cache: false` supaya angka monitoring tidak pernah basi.
- Rate limit aplikasi membaca `CF-Connecting-IP` lewat `X-Forwarded-For` yang di-set nginx, jadi limit tetap per klien.
- Turnstile widget `zyhuka-web` (managed) sudah dibuat untuk `app.zyhuka.my.id`; site key + secret tersimpan di `.env-cf`. Belum dipasang di UI karena situs ini tidak punya form/registrasi — pasang saat ada form kontak atau pendaftaran API key.

Tidak dipakai karena tidak relevan: Cloudflare Tunnel (VPS punya IP publik + nginx), Transform Rules, Origin Rules, Page Rules, Bot Management (mengubah zona bersama akan berdampak ke layanan lain di `akaa.dev`).

## Cek cepat setelah perubahan

```bash
curl -fsS https://api.zyhuka.my.id/api/monitor/health
curl -fsS https://api.zyhuka.my.id/api/openapi.json | jq '.paths|keys'
curl -fsS https://app.zyhuka.my.id/config.js | grep api.zyhuka
```

Monitor harus menampilkan `1/1 HEALTHY`, total request naik, dan tabel "Last 5 Realtime Requests" terisi.
