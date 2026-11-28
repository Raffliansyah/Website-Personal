# Phase 05B — Fondasi BFF lokal

Satu kandidat entrypoint Node di `api/[...path].ts` meneruskan request API ke handler portabel di `server/http/`. Konfigurasi server berada di `server/config/`. Hanya `GET /api/admin/v1/auth/session` dikenali. Adapter platform mengembalikan `503 AUTH_UNAVAILABLE` dan tidak menerbitkan cookie. Respons anonim `{state:"anonymous"}` hanya diuji lewat probe yang diinjeksi oleh harness loopback. Probe tidak memiliki operasi login, sesi, atau akses data. Path API lain mengembalikan JSON 404 jika request mencapai handler.

Local Node membuktikan adapter bisa dipanggil dengan `IncomingMessage` dan `ServerResponse`. Catch-all di runtime Vercel, preservasi raw request-target, precedence terhadap fallback SPA dan file, perilaku path `/api` tanpa segmen berikutnya, serta penanganan request sebelum mencapai fungsi perlu dibuktikan di Preview berizin. Tidak ada perubahan konfigurasi routing/deployment pada fase ini. [Vite di Vercel](https://vercel.com/docs/frameworks/frontend/vite) · [Vercel Node runtime](https://vercel.com/docs/functions/runtimes/node-js)

## Eksekusi lokal

Gunakan paket yang sudah ada, dari root repositori.

```powershell
npm run lint
npm run build
& ./node_modules/.bin/tsc.cmd -p tsconfig.server.json
& ./node_modules/.bin/eslint.cmd api server tests/auth
node --experimental-strip-types --disable-warning=ExperimentalWarning --experimental-test-isolation=none --test tests/auth/bff.test.ts tests/auth/browser-boundary.test.ts
```

Jalankan build sebelum suite agar scan membaca output terbaru. Test server bind `127.0.0.1` pada port sementara dan ditutup setelah suite. Typecheck khusus memakai strict dan NodeNext. `@types/node` terpasang di major 24 sementara targetnya runtime 22.x. Kode hanya menggunakan API yang tersedia di Node 22 dan diverifikasi di 22.16.0. Penyesuaian pin tipe menunggu fase dependensi.

## Konfigurasi, boundary, dan logging

`APP_ENV` menerima `hosted-development`, `preview`, dan `production` pada adapter. `local-test` memerlukan injeksi konteks tes dan origin loopback. `APP_ORIGIN` harus sama persis dengan serialisasi origin URL, dengan HTTPS pada platform. `AUTH_MODE=disabled` wajib. `AUTH_PROVIDER_MODE` dan `AUTH_DATABASE_MODE` hanya menerima `disabled` atau tidak disetel. `VERCEL_ENV`, jika tersedia, harus konsisten. Fixture tidak bisa diaktifkan lewat env. Konfigurasi invalid menghasilkan status aman tanpa menggemakan nilainya.

Kategori server-only untuk fase berikutnya mencakup project ref, Supabase URL dan publishable key, DSN Auth/CMS/proyeksi, CA, encrypted locator key, session digest key, token encryption key ring, CSRF key, rate digest key, dan operation-ticket signing key ring. Fase ini tidak membaca atau membutuhkan nilai kategori tersebut, serta tidak menambahkan `VITE_` variable. Tes graf memeriksa import kode aplikasi browser dan kontrak bersama, menggunakan fixture in-memory untuk import Node builtin, server, API dan dynamic import nonliteral. Scan output build melengkapi pemeriksaan untuk marker yang diketahui. Pemeriksaan ini tidak mengaudit semua paket pihak ketiga, semua jenis asset, atau semua mekanisme bundling mendatang.

Handler mencocokkan request-target mentah dengan path kanonik dan menolak query, percent encoding, dot segments, trailing slash, dan separator ganda. Rute dikenal dengan metode lain mendapat 405 dan Allow. GET session menolak body. Jika Origin dikirim maka Origin harus exact. Helper untuk mutasi memerlukan Origin termasuk saat header absen. Tidak ada CORS credentialed atau referrer-based trust. Proteksi CSRF dengan token terikat sesi adalah pekerjaan Phase 05D.

Body reader diuji hanya lewat harness terisolasi. Reader menerima objek JSON UTF-8 dengan media type yang didukung, menolak body kosong, ambiguity pada header relevan, dan encoding terkompresi. Batas deklarasi serta stream aktual adalah 8 KiB dan deadline baku dua detik. Batas tersebut adalah batas aplikasi, terpisah dari limit platform. Endpoint publik fase ini tidak memproses POST dan tidak memakai body reader. Dalam fase mutasi, integrator harus menutup transport dengan benar setelah body invalid atau timeout.

Respons JSON memakai `Cache-Control: no-store`, `nosniff`, CORP same-origin, Referrer-Policy no-referrer dan request ID buatan server. Error memakai `{error:{code,requestId,message}}` dengan pesan generik. Log mencatat request ID, kategori, route identifier, status, durasi, klasifikasi environment dan kode error. Request URL mentah, body, cookie, auth header dan exception tidak dikirim ke sink. CSP halaman admin dan HSTS pada deployment menunggu review integrasi.

## Handoff Phase 05C

Setelah persetujuan, desain migrasi additive encrypted email locator berisi ciphertext dan key ID dengan AAD owner UUID dan environment, serta fungsi lookup sempit milik definer terpisah. Normalisasi username dengan trim dan lowercase ASCII, validasi panjang/pola dan bind hasil provider ke UUID lokal. Owner disabled dan kegagalan password/lookup mengembalikan hasil generik. Uji adapter password provider dan lookup secara sintetis, termasuk owner berubah, UUID mismatch dan fixture generic response. Interface provider/database baru diperkenalkan ketika dipakai. Dependensi calon `@supabase/supabase-js@2.95.0`, `pg@8.16.3` dan `@types/pg@8.15.5` mungkin pertama diperlukan untuk wiring provider dan lookup PostgreSQL 05C. Verifikasi engine, peer, lisensi, advisory dan lockfile menunggu izin registry dan instalasi.

Aktivasi login menunggu CSRF/rate limit/sesi di 05D, TOTP/AAL2 dan recovery di 05E, serta owner approval untuk schema, role, TLS, akun dan hosted integration. Usulan TTL 30 menit idle, 8 jam absolut dan recent-auth 10 menit. Proof tidak melebihi lima menit dengan receipt 24 jam. AES-256-GCM untuk token dan HMAC-SHA-256 untuk tiket tetap mengikuti Phase 05A. Keempat migrasi lama tetap LF dan byte-identik. Kebijakan line ending masa depan menunggu persetujuan terpisah.
