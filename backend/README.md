# Backend Zyhuka — batch 1

API mandiri untuk VPS Ubuntu, terpisah dari frontend Vercel. Ini bukan proxy ke API referensi. Sebelas path berikut memiliki implementasi lokal GET dan POST:

- `/api/kiyoraai`: scraper Kiyora AI dengan action `chat`, `reset`, `history`, dan `imagine`, plus riwayat per `session_id`.
- `/api/aio`: downloader universal AllDownloader (scraper JH a.k.a Dhika / Fiony Bot) untuk video atau audio dari URL yang didukung sumber. Wajib mengirim `url`; `format` berisi `video` atau `audio`.
- `/api/ytdl`: downloader YouTube SaveTube (scraper JH a.k.a Dhika / Fiony Bot) dengan metadata, audio MP3, dan pilihan video 144p sampai 1080p. Wajib mengirim `url`; `quality` opsional, misalnya `720p`.
- `/api/igdl`: downloader Instagram Snapgram (scraper JH a.k.a Dhika / Fiony Bot) untuk post, reel, TV, stories, atau profil. Wajib mengirim `url`.
- `/api/mimoai`: scraper Xiaomi MiMo Studio. Butuh `MIMO_COOKIE` berisi header Cookie dengan token `xiaomichatbot_ph`.
- `/api/tools/tmailcloud`: email sementara TMailCloud (scraper JH a.k.a Dhika / Fiony Bot) dengan mode `domains`, `generate`, `custom`, dan `check`. Wajib mengirim `mode`; `target` untuk username/email dan `domain` untuk mode custom.
- `/api/tools/base64`: encode/decode UTF-8 dengan validasi Base64.
- `/api/tools/hash`: SHA-256 dan SHA-512.
- `/api/tools/uuid`: UUID v4, maksimal 10 per request.
- `/api/games/maths`: soal hitung acak dan jawaban, sepuluh level.
- `/api/system/info`: informasi proses API.

Endpoint lain dalam inventaris lama belum tersedia. Katalog `/api/openapi.json` menampilkan hanya handler di atas. `/healthz` memeriksa proses; `/readyz` memeriksa PostgreSQL. `/ws` mengirim kontrak Monitor frontend setiap dua detik, berdasarkan metrik API ini sendiri.

## Monitoring real-time

Semua angka berasal dari request nyata yang masuk ke proses ini. Tidak ada data contoh, tidak ada IP/UA/query yang disimpan.

- **WebSocket `/ws`**: frame `{type:"stats"}` sesuai kontrak frontend, dikirim tiap `MONITOR_SOCKET_MS` (default 2000, batas 250 sampai 30000). Client boleh mengirim `ping` dan menerima `{type:"pong"}`; server juga mem-ping tiap `MONITOR_HEARTBEAT_MS` (default 15000) dan memutus socket mati. Batas client: `MONITOR_MAX_WS_CLIENTS` (default 25).
- **HTTP API** (fleksibel, tanpa socket terbuka, semua `Cache-Control: no-store`):
  - `GET /api/monitor/snapshot` - frame lengkap yang sama dengan `/ws`.
  - `GET /api/monitor/health` - node, database, uptime, koneksi aktif.
  - `GET /api/monitor/endpoints?q=&sort=requests|errors|latency|success_rate&order=asc|desc&min_requests=&limit=&offset=` - katalog endpoint dengan filter, urutan, dan pagination.
  - `GET /api/monitor/recent?limit=1..200` - request terakhir (memori, dilengkapi dari tabel `request_events` bila kurang).
  - `GET /api/monitor/history?days=1..90` - riwayat harian request dan error.
  - `GET /api/monitor/traffic` - bucket status, jumlah per method, hit per endpoint, per-jam 24 jam.
- **Metrik terukur**: latensi p50/p95/p99 (ring buffer, bukan rata-rata saja), EWMA per endpoint, rata-rata per endpoint, laju request per menit (60 dan 300 detik terakhir), request aktif saat ini dan puncaknya, hit per method (GET/POST/OTHER), bucket 2xx sampai 5xx.
- **Redis (opsional, `REDIS_URL`)**: cache panas 200 event request terakhir untuk `/api/monitor/recent`, tahan restart API. Kalau Redis mati, API tetap jalan dari memori + PostgreSQL; statusnya muncul di `monitoring.cache`.
- **PostgreSQL (migrasi v2)**: checkpoint agregat tiap `MONITOR_FLUSH_MS` (default 10 detik) ke `runtime_checkpoint`, dan event request (waktu, method, endpoint, status, latensi) ke `request_events` dengan retensi 7 hari. Counter total selamat dari restart karena checkpoint dimuat saat start.
- **Konfigurasi lewat env**: lihat `.env.example`. Semua nilai dibatasi rentang amannya di kode.
- **Dev tanpa DB**: `ALLOW_MEMORY_STORE=1` menjalankan store in-memory (data hilang saat restart). Jangan dipakai untuk produksi.

## Isolasi pada VPS

Compose project: `zyhuka-api-v2`. Folder instalasi: `/opt/zyhuka-api-v2`. Port host: **127.0.0.1:3100**, diperiksa ulang sebelum instalasi. PostgreSQL tidak menerbitkan port host. Tidak menggunakan MySQL 3306/Redis 6379 atau database Pterodactyl. API dan DB masing-masing dibatasi 1 CPU dan RAM 512 MiB.

Skrip `ops/install-backend-vps.sh` hanya mendukung instalasi pertama. Ia menolak folder/resource Zyhuka yang sudah ada, menyimpan password acak di `backend/.env` dengan izin 600, dan menjalankan hanya stack baru. Ia tidak mengubah atau me-restart Nginx, Wings, pteroq, gate-ptero, mail, firewall atau container lain. Source checkout dipatok ke commit yang diberikan.

Database mempunyai role aplikasi non-superuser, schema sendiri, versioning migrasi dan registry endpoint. Connection pool maksimum lima koneksi. Metrik agregat disimpan sebagai checkpoint setiap sepuluh detik dan saat shutdown normal. Kegagalan mendadak dapat menghilangkan metrik sejak checkpoint terakhir; ini bukan ledger billing. Riwayat harian dibatasi 30 hari dan per-jam 24 jam; total counter tetap tersimpan. Model checkpoint memakai satu replica API.

Raw IP, user-agent, query string, teks input dan hasil endpoint tidak disimpan dalam metrik. Respons Monitor menandai IP/UA `not collected`. Deteksi serangan, failover multi-node serta statistik Aether belum diimplementasikan: field unsupported ditandai, algoritma tidak dipalsukan. Latensi per-endpoint memakai EWMA dengan bobot sampel baru 0,35.

Mode proxy `private` hanya sesuai selama port API dibatasi loopback dan network Docker terisolasi. Saat memasang vhost, Nginx harus **mengganti** `X-Forwarded-For` dengan `$remote_addr`, bukan menerima rantai client secara mentah. Konfigurasi publik/domain akan dikerjakan setelah stack lokal lolos; frontend belum dialihkan.

## Pemeriksaan di VPS setelah instalasi

```bash
curl -fsS http://127.0.0.1:3100/readyz
curl -fsS 'http://127.0.0.1:3100/api/tools/base64?text=Halo'
curl -fsS 'http://127.0.0.1:3100/api/games/maths?level=easy'
```

Password database dibuat di VPS. Jangan mengirim `.env`, private key, atau output `docker compose config` yang menampilkan nilai secret ke chat.

## Uji development

```bash
npm ci --prefix backend
npm test --prefix backend
```

Uji HTTP/WebSocket memakai store terisolasi. Untuk uji PostgreSQL sungguhan, atur `TEST_DATABASE_URL` ke database **khusus test**. Uji itu menjalankan migrasi dan menulis checkpoint. `TEST_CREATE_SCHEMA=1` hanya untuk DB test kosong dengan role yang berhak membuat schema. Jangan arahkan variabel test ke database produksi atau Pterodactyl.

Docker image dijalankan dengan Node.js 22 sebagai user non-root, filesystem read-only dan resource limits. Log dirotasi. PostgreSQL menggunakan volume terpisah. Jika instalasi gagal, jangan menghapus volume; kirim keluaran status stack Zyhuka untuk diperiksa.
