# KNOWLEDGE.md — Zyhuka API

Dokumen ini adalah peta teknis singkat-padat untuk agent yang perlu memahami, merawat, atau mengembangkan Zyhuka. Fokusnya pada perilaku nyata di kode dan produksi, bukan rencana. Audit: 20 November 2026.

## 1. Identitas dan batas sistem

| Item | Nilai |
|---|---|
| Frontend | `https://app.zyhuka.my.id` (alias `https://zyhuka-apiv2.vercel.app`) |
| API | `https://api.zyhuka.my.id` (alias `https://zyhukav2.akaa.dev`) |
| WebSocket | `wss://api.zyhuka.my.id/ws` |
| VPS | `192.53.168.36`, API container di `127.0.0.1:3100` |
| Frontend host | Vercel, output statis dari `dist/` |
| Backend host | Docker Compose: API Node 22 + PostgreSQL 17 + Redis 7 |
| Routing | Cloudflare → Nginx VPS → API container |
| Bahasa | UI dan dokumentasi berbahasa Indonesia; identifier kode berbahasa Inggris |

Zyhuka adalah katalog API publik tanpa autentikasi. Pengguna membuka Playground untuk mencoba endpoint, atau memanggil API langsung. Monitor menampilkan metrik runtime lewat WebSocket. Tidak ada akun, API key, database pengguna, atau penyimpanan payload request.

Batas penting:

- API publik, bukan multi-tenant. Siapa pun yang bisa menjangkau domain dapat memakai endpoint selama rate limit mengizinkan.
- Satu replica API. Sesi Kiyora dan rate limit disimpan di memori proses; menjalankan dua replica akan memecah state.
- Snippet bukan sandbox OS. Isolasinya `node:vm` di child process, bukan container/VM terpisah.
- Frontend adalah snapshot bundle React yang sudah diminifikasi/diformat, bukan source JSX yang nyaman. Perubahan UI yang besar sebaiknya dilakukan dengan hati-hati atau dengan membangun source baru.

## 2. Peta repositori

| Path | Isi |
|---|---|
| `src/index.html` | Shell HTML, tema awal, load `/config.js`, `/assets/app.js`, vendor, styles |
| `src/app.js` | Bundle React: routing, Home, Playground, Privacy, Terms; ±14 ribu baris |
| `src/monitor.js` | Bundle Monitor + Chart.js; ±13 ribu baris, dimuat dinamis |
| `src/services.js` | Cache katalog OpenAPI, dedupe request, fallback snapshot |
| `src/devlog.js` | Panel log in-page: fetch/XHR/error/performance |
| `src/clay.js` | Hero motion, clipboard, back-to-top |
| `src/clay.css`, `src/styles.css` | Claymorphism, token warna, utilitas |
| `public/config.js` | `window.ZYHUKA_CONFIG` + override query string |
| `public/openapi.snapshot.json` | Fallback katalog; saat audit 311 path, tertinggal dari live 315 |
| `scripts/build.mjs` | Build esbuild + copy 5 route statis |
| `scripts/serve.mjs` | Static dev server tanpa dependency runtime |
| `backend/src/server.js` | Bootstrap env, store, cache, metrics, sinyal shutdown |
| `backend/src/app.js` | Fastify, CORS, rate limit, hooks, health, monitor, WS, snippet routes |
| `backend/src/routes.js` | Registry 11 endpoint mandiri + generator OpenAPI |
| `backend/src/metrics.js` | Counter, percentile, EWMA, frame monitor |
| `backend/src/store.js` | PostgreSQL schema/migrasi/checkpoint/events; MemoryStore |
| `backend/src/cache.js` | Redis hot cache 200 event terakhir (bukan source of truth) |
| `backend/src/snippet/` | Katalog 301 snippet, sinkronisasi, service, sandbox, child runtime, sample |
| `backend/src/{kiyora,aio,ytdl,igdl,tmailcloud,mimo}.js` | Wrapper/scraper endpoint |
| `backend/compose.yaml` | API + PostgreSQL + Redis, limit resource, network internal |
| `backend/Dockerfile` | Node 22 non-root, runtime read-only, port 3100 |
| `ops/nginx-zyhuka.conf` | Reverse proxy, XFF, WebSocket, cache bypass |
| `ops/install-backend-vps.sh` | Installer pertama; tidak menyentuh layanan lain |
| `backend/test/*.js` | Kontrak app, metrics, PostgreSQL |
| `scripts/*.test.mjs` | Route, desain, performa, services |
| `backend-plan/` | Inventaris kontrak lama; bukan endpoint yang sudah diimplementasikan |

`dist/` bersifat disposable. Jangan edit hasil build; edit `src/`, `public/`, atau `scripts/`.

## 3. Model runtime dan request lifecycle

```
Browser
  │  HTTPS
  ▼
Cloudflare (DNS/TLS/WAF; cache bypass untuk API)
  │
  ▼
Nginx VPS :443
  │  proxy_pass 127.0.0.1:3100
  │  X-Forwarded-For, Upgrade/Connection untuk /ws
  ▼
Fastify API
  ├─ onRequest  : request_id, mulai timer, metrics.begin
  ├─ preHandler : rate limit
  ├─ handler    : validasi → wrapper/scraper/snippet
  ├─ onSend     : Cache-Control
  └─ onResponse : metrics.end, simpan event, flush periodik
        ├─ PostgreSQL: registry, checkpoint, request_events, snippets
        └─ Redis: list 200 event terakhir, meta snippet
```

Alur satu request:

1. Browser memanggil API memakai base URL dari katalog (`servers[0].url`) atau `?api=`.
2. Nginx meneruskan request dan menimpa `X-Forwarded-For` dengan IP klien Cloudflare.
3. Fastify membuat `request_id` (`req-<uuid>`), lalu rate limit memeriksa IP.
4. Handler memvalidasi query/body dengan JSON Schema. GET memakai query; POST memakai body.
5. Handler memanggil wrapper upstream atau menjalankan snippet.
6. Respons sukses `{success:true,data,request_id}`; gagal `{success:false,error:{code,message},request_id}`.
7. `onResponse` mencatat metrik, mendorong event ke Redis, dan menandai event untuk flush PostgreSQL.

## 4. Frontend

### 4.1 Build dan serving

- `npm run build` menjalankan `scripts/build.mjs`: esbuild menulis `dist/assets/{app,monitor,services,devlog,clay}.js` dan CSS, lalu menyalin `public/`.
- `src/index.html` disalin menjadi `/index.html`, `/playground/index.html`, `/monitor/index.html`, `/privacy/index.html`, `/terms/index.html` agar deep link statis bekerja.
- `_redirects` menangani host yang tidak mendukung clean URL.
- Tidak ada framework runtime tambahan di luar vendor yang sudah dibundel. Tidak ada hot reload; dev server membangun sekali lalu menyajikan `dist/`.
- `public/assets/vendor-DHMKXF-P.js` adalah vendor React/Router yang sudah disiapkan; build tidak menghasilkan hash baru untuk file ini.

### 4.2 Konfigurasi runtime

`public/config.js` dieksekusi sebelum bundle aplikasi:

```js
window.ZYHUKA_CONFIG = {
  specUrl: "https://api.zyhuka.my.id/api/openapi.json",
  websocketUrl: "wss://api.zyhuka.my.id/ws",
  apiBaseUrl: "", // kosong = pakai servers[0].url dari spec
};
```

Override query string, dibaca saat startup:

| Query | Efek |
|---|---|
| `?backend=https://host` | Mengisi ketiga URL sekaligus |
| `?spec=https://host/api/openapi.json` | Hanya katalog |
| `?ws=wss://host/ws` | Hanya WebSocket |
| `?api=https://host` | Hanya base eksekusi; menimpa `servers[0].url` di katalog |
| `?log=1` | Membuka panel devlog otomatis |

Prioritas: query string > `window.ZYHUKA_CONFIG` > default di kode. Ini penting untuk testing lokal tanpa mengubah build.

### 4.3 Routing dan halaman

| Route | Komponen | Isi |
|---|---|---|
| `/` | `w1` | Hero, statistik, katalog endpoint, FAQ, CTA |
| `/playground` | `gS` | Katalog + form request + respons |
| `/monitor` | `Ck` | Dashboard WebSocket + Chart.js |
| `/privacy` | `Nk` | Kebijakan privasi |
| `/terms` | `zk` | Ketentuan penggunaan |

`Lk` adalah router utama. Header `m1` memakai React Router dan `aria-current` untuk halaman aktif. Tema disimpan di `localStorage` dengan key `zyhuka-theme`; default `light`. Toggle menambahkan class `light`/`dark` ke `<html>`.

### 4.4 Playground

Fungsi utama:

- `loadCatalog()` di `services.js` mengambil OpenAPI. Cache online 5 menit, cache fallback 1 menit, request bersamaan di-dedupe.
- Jika fetch gagal, dipakai `/openapi.snapshot.json`. Snapshot saat ini 311 path dan **tidak memuat** `/api/aio`, `/api/ytdl`, `/api/igdl`, `/api/tools/tmailcloud`; fallback bisa menampilkan katalog yang tidak lengkap atau endpoint lama yang sudah 404.
- Endpoint dikelompokkan berdasarkan tag pertama. Pencarian mencakup path, summary, description, dan tag. Tiap grup menampilkan 8 item, lalu tombol “Tampilkan semua”.
- `MemoEndpoint` di-memo agar render katalog besar tidak mahal.
- Form dibangun dari schema: GET → query, POST → JSON body. `additionalProperties:false` membuat field asing ditolak.
- `x-input-file` menandai endpoint yang membutuhkan file sample; Playground otomatis menyiapkan POST dan memuat sample dari `/samples/`.
- Array `args` dipecah dengan koma. File dikirim sebagai base64. Batas frontend 5 MB per file.
- Respons dideteksi dari `Content-Type`: JSON, gambar, audio, video, atau teks. Tersedia tab Body/Headers/cURL, status, durasi, dan ukuran.
- Base eksekusi memakai `servers[0].url` dari spec. Jika `apiBaseUrl` diisi, nilai itu yang dipakai.

### 4.5 Monitor

- Hanya membuka satu WebSocket ke `websocketUrl`; tidak polling HTTP untuk data utama.
- Cache terakhir disimpan di `localStorage` key `zyhuka-monitor-cache-v3` agar dashboard tidak kosong saat reconnect.
- Reconnect memakai backoff 3 detik × percobaan, maksimum 30 detik. Setelah 3 kegagalan, tampil layar error dengan tombol reload.
- Data cache digabung dengan frame baru. Jika `uptime_sec` turun tajam atau total hit mundur, cache dianggap stale dan diganti, bukan digabung.
- Chart.js menampilkan traffic 7 hari, endpoint populer, dan sparkline 24 jam. Tabel endpoint dipaginasi 5 per halaman.
- Angka dianimasikan singkat; angka besar tetap mono/tabular agar tidak menggeser layout.
- Monitor menampilkan `attacks: 0`, `aether: "N/A"`, dan failover 0 karena fitur itu belum ada. Jangan mengarang data serangan.

### 4.6 Devlog dan performa

- `?log=1` membuka panel `#zlog`. Panel menyimpan maksimum 200 entri, menampilkan 60, dan 20 error terakhir.
- Instrumentasi mencakup `fetch`, XHR, `window.onerror`, `unhandledrejection`, dan Performance API.
- Devlog hanya untuk debugging; tidak mengirim log ke server.
- Budget performa: JS awal 283.7 KB (89.3 KB gzip), batas 320 KiB. `monitor.js` dan Chart.js dimuat dinamis hanya di `/monitor`.
- Font dilayani lokal dari `public/fonts/`: Satoshi dan mono, tanpa Google Fonts.
- Tidak ada analytics pihak ketiga.

## 5. Backend

### 5.1 Startup

`server.js`:

1. Memuat `.env` bila ada, tanpa menimpa env container.
2. Menentukan `DATA_DRIVER=auto|postgres|memory`, `CACHE_DRIVER=auto|redis|memory`.
3. Membuat store dan cache; bila PostgreSQL/Redis gagal, fallback ke memori dengan log.
4. Menginisialisasi schema/migrasi PostgreSQL, lalu memuat checkpoint.
5. Membuat `SnippetService`, memuat katalog dari DB, dan menyinkronkan upstream bila cache >24 jam.
6. Menjalankan Fastify pada `0.0.0.0:3100`.
7. Memasang handler `SIGTERM`/`SIGINT`: berhenti menerima request, flush event, tutup store/cache.

Mode produksi memakai PostgreSQL dan Redis. Mode memori berguna untuk test lokal, tetapi metrik hilang saat restart.

### 5.2 Middleware dan batas

| Aspek | Nilai |
|---|---|
| Body limit | 8 MB |
| Request receive timeout | 15 detik |
| Connection timeout | 65 detik |
| Rate limit global | 120 request/menit/IP |
| Rate limit snippet | 30 request/menit/IP |
| CORS | Origin diizinkan dari `CORS_ORIGINS`; tanpa Origin (curl) diizinkan |
| Credentials | false |
| `trustProxy` | `private`; Nginx menimpa XFF |
| Log | Request logging dimatikan; error tetap dicatat |
| Response cache | `no-store` untuk API; OpenAPI publik `max-age=60` (Nginx tetap menambahkan no-store) |

Health `GET /healthz` dan `GET /readyz` dikecualikan dari rate limit. `/healthz`, `/readyz`, `/api/openapi.json`, `/ws`, `/api/monitor/*`, dan OPTIONS dikecualikan dari metrik endpoint.

### 5.3 Kontrak respons

Sukses:

```json
{
  "success": true,
  "data": {},
  "request_id": "req-..."
}
```

Gagal:

```json
{
  "success": false,
  "error": { "code": "VALIDATION_ERROR", "message": "..." },
  "request_id": "req-..."
}
```

Kode error yang muncul: `VALIDATION_ERROR` (400), `NOT_FOUND` (404), `UPSTREAM_ERROR` (422/502/503), `RATE_LIMITED` (429), `INTERNAL_ERROR` (500). 404 dari route yang tidak ada tidak selalu menyertakan `request_id` karena dibuat oleh not-found handler Fastify.

### 5.4 Validasi GET/POST

Setiap endpoint mandiri punya schema yang sama untuk GET dan POST:

- GET: parameter di query string.
- POST: parameter di JSON body.
- Field wajib, enum, `minLength`, `maxLength`, `pattern`, dan `additionalProperties:false` ditegakkan AJV.
- `removeAdditional:false`, jadi field asing menghasilkan 400, bukan dibuang diam-diam.
- Validasi berjalan sebelum wrapper upstream; error validasi tidak memanggil upstream.

### 5.5 OpenAPI

`GET /api/openapi.json` dihasilkan dari registry, bukan file statis. Isinya:

- 11 endpoint mandiri.
- 3 route meta snippet: `/api/snippets`, `/api/snippets/stats`, `/api/{slug}/source`.
- 301 route snippet `/api/{slug}`.
- Total live saat audit: **315 path**. Angka ini berubah jika katalog snippet berubah.
- `servers[0].url` adalah base API publik.
- Endpoint monitor, health, dan `/ws` tidak dimasukkan ke spec.

## 6. Endpoint mandiri

| Path | Tag | Input inti | Perilaku |
|---|---|---|---|
| `/api/kiyoraai` | AI | `action=chat\|history\|reset\|imagine`, `prompt`, `session_id` | Chat Kiyora; sesi di memori proses |
| `/api/mimoai` | AI | `input`, `model`, `thinking`, `web_search`, `conversation_id` | MiMo AI Studio; butuh cookie |
| `/api/aio` | Downloader | `url`, `format=video\|audio` | All-in-one downloader |
| `/api/ytdl` | Downloader | `url`, `quality` | YouTube downloader |
| `/api/igdl` | Downloader | `url` | Instagram downloader |
| `/api/tools/tmailcloud` | Tools | `mode=domains\|generate\|custom\|check`, `domain`, `target` | Temp mail |
| `/api/tools/base64` | Tools | `text`, `action=encode\|decode` | Base64 UTF-8 |
| `/api/tools/hash` | Tools | `text`, `algorithm` | Hash hex |
| `/api/tools/uuid` | Tools | `count` 1–10 | UUID v4 |
| `/api/games/maths` | Games | `level` | Soal matematika acak |
| `/api/system/info` | System | — | Service, versi, uptime, runtime, RSS |

Catatan implementasi:

- **Kiyora**: `chat` menyimpan history di `Map` per `session_id`; restart menghapus sesi. `imagine` hanya mengembalikan URL gambar yang dibangun, bukan mengunduh file. Upstream timeout 60 detik; kegagalan chat → 503.
- **MiMo**: cookie `MIMO_COOKIE` wajib. Tanpa cookie, 503. Cookie kedaluwarsa akan terlihat sebagai error upstream. Respons adalah teks/reasoning dari stream SSE, bukan objek chat lengkap.
- **AIO**: hanya URL `http/https`; scraper memakai `alldownloader` dan mengembalikan hingga 12 media. Retry 3× untuk 502/503/504. `status:false` dari upstream → 422.
- **YTDL**: kualitas `^\d{3,4}p$`; scraper mengambil audio dan semua format video sekaligus, sehingga bisa berat. Output memilih format sesuai `quality`, plus daftar `video_formats`.
- **IGDL**: memakai layanan Turnstile; penyelesaian captcha bisa sampai 60 detik. `downloadUrl` diganti `originalUrl` agar bisa dipakai langsung. `mp3Url` bergantung gateway dan bisa gagal.
- **TMailCloud**: wrapper meneruskan parameter apa adanya. `check` bisa 422 jika kuota D1 upstream habis; itu kegagalan upstream, bukan bug wrapper.
- **Base64 decode**: memvalidasi bentuk base64 dan melakukan round-trip; input tidak valid → 400, bukan output sampah.
- **Maths**: level `noob` hanya penjumlahan; level lain memakai +, −, ×, ÷. Pembagian dibangun agar hasilnya bulat.
- **System info**: `version` berasal dari `package.json`; uptime proses dan RSS bukan uptime host.

## 7. Platform snippet

Snippet adalah 301 contoh kode dari upstream `https://codes-snippet.kaai.my.id`. Saat audit: 300 JavaScript, 1 teks, 301 memiliki kode, 186 tag. Pengguna dapat membaca source dan menjalankannya dari Playground.

### 7.1 Route

| Route | Fungsi |
|---|---|
| `GET /api/snippets` | Daftar snippet; filter `q`, `language`, `tag`, `limit`, `offset` |
| `GET /api/snippets/stats` | Total, bahasa, tag, status sync, runtime, agregat run |
| `GET /api/{slug}/source` | Source code + metadata |
| `GET /api/{slug}` | Eksekusi lewat query |
| `POST /api/{slug}` | Eksekusi lewat JSON body |

Rate limit eksekusi 30/menit/IP. Route meta dan eksekusi tidak masuk katalog endpoint Monitor; semuanya tercatat sebagai `__unmatched__` pada metrik per-endpoint, tetapi tetap masuk total request.

### 7.2 Sinkronisasi katalog

- Saat startup, service memuat snippet dari PostgreSQL.
- Jika `synced_at` lebih tua dari 24 jam, sinkronisasi berjalan di background; ada interval 24 jam.
- Katalog upstream diambil per halaman 100 item, lalu detail diambil dengan concurrency 8.
- Hasil disimpan ke tabel `snippets`; snippet yang hilang dari upstream dihapus setelah masa tenggang 2 menit agar sync parsial tidak menghapus data sehat.
- Jika upstream gagal, katalog DB tetap dipakai. API tidak kosong hanya karena upstream down.
- Sync tidak memakai autentikasi.

### 7.3 Sample input

`backend/src/snippet/samples.js` menyediakan contoh input/file untuk 301 endpoint. OpenAPI menambahkan `x-sample` dan `x-input-file`. Playground memakai metadata ini untuk mengisi form dan memuat file dari `/samples/`. Ini hanya membantu UI; eksekusi tetap divalidasi oleh schema snippet.

### 7.4 Eksekusi dan sandbox

Alur:

1. Route mencari snippet berdasarkan slug.
2. Parent membuat scratch directory unik di `/tmp`.
3. Input dan file (base64) ditulis ke scratch; file dibatasi 5 MB di frontend dan 6 MB hasil file.
4. Parent menjalankan child Node dengan `--max-old-space-size=128`, environment minimal, dan cwd scratch.
5. Child mengeksekusi kode di `node:vm` dengan timeout 25 detik.
6. Hasil dikirim kembali lewat JSON; stdout dibatasi ±12 MB, stderr ±4 KB.
7. Parent selalu menghapus scratch, termasuk saat timeout/gagal.

Batas runtime produksi: concurrency 3, queue 40, timeout 25 detik. Di test, concurrency biasanya 1–2. Jika queue penuh, request ditolak, bukan menunggu tanpa batas.

### 7.5 Child runtime

- `node:vm` dengan context sendiri; kode tidak berjalan di scope parent.
- `require` di-shim. Modul yang diizinkan antara lain `axios`, `fetch`, `crypto`, `url`, `querystring`, `buffer`, `util`, `events`.
- Modul berisiko diblokir, termasuk `child_process`, `cluster`, `worker_threads`, `vm`, `v8`, `inspector`, `module`, `repl`, `net`, `tls`, `dgram`, `dns`.
- `fs` dibatasi ke scratch directory; operasi seperti `readdir`, `copyFile`, dan beberapa API lain tidak tersedia.
- `process` adalah shim: `env` kosong/minimal, `exit` ditolak, `argv` terbatas. Tujuannya mencegah snippet membaca secret atau mematikan proses.
- `console` dibatasi 100 log.
- Hasil maksimum 2 MB; file hasil maksimum 6 MB. Kelebihan dipotong dan ditandai.
- Kode ESM `import` ditransformasi ke CJS bila memungkinkan.
- Child menunggu aktivitas async selesai (idle ±12 detik) sebelum melaporkan hasil.

### 7.6 SSRF dan batas keamanan

`axios` dan `fetch` memiliki guard: hostname di-resolve, alamat private/loopback/link-local ditolak, redirect dibatasi 5. Namun:

- Modul mentah `http` dan `https` diekspos. Pemakaian `http.get`/`https.request` dapat melewati guard `axios`/`fetch`.
- `safeFetch` memeriksa hostname sebelum fetch; DNS rebinding di antara resolusi dan koneksi masih mungkin.
- `node:vm` bukan batas keamanan OS. Tidak ada seccomp, namespace, atau container per eksekusi.
- Karena itu, snippet harus diperlakukan sebagai kode semi-tepercaya. Jangan pernah memasukkan secret ke environment child atau menganggap sandbox ini setara layanan eksekusi kode publik.

## 8. Monitoring

### 8.1 Model metrik

`metrics.js` menyimpan:

- Counter total request, sukses, error, dan 12 bucket: 11 endpoint mandiri + `__unmatched__`.
- Latensi per endpoint: sampel maksimum 200, percentile nearest-rank (p50/p95/p99).
- Latensi global: maksimum 1000 sampel.
- EWMA latensi: `0.65 × lama + 0.35 × baru`.
- Riwayat 5.000 waktu request terakhir.
- Riwayat harian dan per jam untuk grafik.
- Event terbaru, maksimum 50 di frame; event pending untuk flush maksimum 1.000 per siklus.

Request yang dikecualikan dari metrik: health, ready, OpenAPI, WS, seluruh `/api/monitor/*`, dan OPTIONS. Snippet dan 404 masuk `__unmatched__`, jadi total tetap terhitung tetapi tidak muncul sebagai endpoint tersendiri.

### 8.2 Persistensi

- Checkpoint disimpan setiap 10 detik dan saat shutdown.
- Event ditulis ke PostgreSQL lebih dulu, lalu checkpoint; jika flush gagal, `databaseHealthy=false` dan node tampil degraded.
- `request_events` disimpan 7 hari.
- Riwayat harian default 30 hari (maksimum 90), hourly 24 jam.
- Checkpoint menyimpan counter, history, error history, hourly, dan method count. Sampel latensi dan 5.000 request time tidak dipersist; setelah restart percentile/EWMA mulai dari data baru.

### 8.3 WebSocket `/ws`

- Maksimum 25 klien.
- Frame yang sama dengan snapshot dikirim segera setelah connect, lalu setiap 2 detik.
- Heartbeat ping 15 detik; klien mati di-terminate.
- Payload masuk maksimum 1.024 byte. Hanya `ping` atau `{"type":"ping"}` yang diterima; pesan lain menutup koneksi dengan code 1008.
- Klien lambat (>64 KB buffer) ditutup dengan 1013.
- Origin diperiksa terhadap allowlist yang sama dengan CORS.
- Frame berisi `metrics`, `data` (traffic/history/endpoint), `attack_detection` (belum aktif), `failover` (0), dan `aether` (`N/A`).

### 8.4 HTTP monitor

| Route | Isi |
|---|---|
| `GET /api/monitor/snapshot` | Frame lengkap; perhatikan bentuk `success.data.data.metrics` |
| `GET /api/monitor/recent` | Event terbaru dari Redis + frame + PostgreSQL, didedupe |
| `GET /api/monitor/endpoints` | Katalog endpoint; sort `requests/errors/latency/success_rate`, limit 200 |
| `GET /api/monitor/traffic` | Traffic series |
| `GET /api/monitor/history` | Request/error history |
| `GET /api/monitor/health` | Ringkasan health |

`recent.total` adalah jumlah item yang dikembalikan, bukan total event sepanjang waktu.

## 9. PostgreSQL dan Redis

### 9.1 PostgreSQL

Schema `zyhuka`, pool maksimum 5 koneksi, statement timeout 5 detik. Migrasi memakai advisory lock agar aman dari dua proses yang start bersamaan.

| Tabel | Fungsi |
|---|---|
| `schema_versions` | Versi migrasi yang sudah diterapkan |
| `endpoint_registry` | Daftar path aktif/nonaktif; registry di-update saat start |
| `runtime_checkpoint` | Counter, history, error history, hourly, method count |
| `request_events` | Event request terbaru; retensi 7 hari |
| `snippets` | Katalog snippet, source, metadata, sample |

Saat start, endpoint yang tidak ada di registry ditandai nonaktif, bukan dihapus. Ini menjaga histori. Test PostgreSQL lama masih mengharapkan `rowCount = 5`; saat ini ada 11 endpoint, jadi test itu akan gagal bila `TEST_DATABASE_URL` diisi. Perbaiki ekspektasi test sebelum menjalankan suite PostgreSQL.

### 9.2 Redis

Redis bukan source of truth.

- List `zyhuka:recent_events` menyimpan 200 event terakhir (`LPUSH` + `LTRIM`).
- Meta sync snippet disimpan 24 jam.
- `zyhuka:snippet:<slug>` ditulis dengan TTL 300 detik, tetapi **tidak pernah dibaca**; response selalu `cached:false`. Ini cache write-only, bukan bug korektnes tetapi menyesatkan.
- AOF/RDB dimatikan; restart Redis menghilangkan cache. PostgreSQL tetap memegang data.
- `maxmemory` 128 MB, kebijakan `allkeys-lru`.
- Koneksi memakai lazy connect dan offline queue dimatikan agar API tidak menggantung saat Redis down.

<!-- CONTINUE2 -->
