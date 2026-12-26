# AGENTS.md

Repo ini menyimpan memori kerja di `.agents/memory/`.

Sebelum mengerjakan apa pun: baca `README.md`, `RULES.md`, `SKILLS.md`, `PROJECT.md`, dan `DECISIONS.md` di folder itu, lalu baca `SKILL.md` untuk skill yang relevan di `.agents/skills/`.

Ringkasnya:

- Setiap pekerjaan UI/UX wajib memakai `antislop`, `antislop-ui`, dan `antislop-human`. Tambah `antislop-layoutmobile` untuk pekerjaan responsif dan `antislop-copywriting` untuk teks.
- Setiap klaim selesai wajib memakai `verification-before-completion`.
- Setiap verifikasi visual wajib memakai Chromium nyata (`npm run qa:browser`) dan screenshot-nya wajib dilihat sendiri.
- Jangan mengarang angka, testimoni, klaim keamanan, atau uptime.
- Jangan commit, push, atau mengubah akun Vercel tanpa diminta.
