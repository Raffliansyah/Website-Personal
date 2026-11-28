# Phase 05C.2A — Dependency readiness

Riset dan pengujian 27 November 2026. **NO-GO untuk persetujuan instalasi.** Empat pin di bawah lulus uji kompatibilitas lokal, tetapi baseline tooling memiliki tujuh entri high yang juga muncul pada kandidat. Graph production-only yang diuji tidak melaporkan advisory. Pemilik perlu menyetujui remediasi baseline atau membuat keputusan risiko yang mencakup tooling build, dev, dan CI sebelum instalasi. Semua runtime Auth nyata dan integrasi hosted tetap HOLD.

## Baseline dan akses registry

Node 22.16.0, npm 11.15.0, React dan React DOM 19.2.7, TypeScript 6.0.3, Vite 8.0.16, plugin React 6.0.2, React Compiler 1.0.0, ESLint 10.4.1, typescript-eslint 8.60.1 dan @types/node 24.13.1. Pemeriksaan versi terhadap 161 manifest paket terpasang tidak menemukan paket wajib hilang atau versi berbeda. `npm ls --all --json` exit 0. Pemeriksaan ini membandingkan metadata pemasangan, dengan verifikasi integritas tarball npm dilakukan di workspace sementara.

Registry efektif `https://registry.npmjs.org/`, strict TLS aktif, tanpa registry scope khusus untuk `@supabase` atau `@types`. Eksekusi sandbox melaporkan offline dan lookup awal mendapat ENOTCACHED. Jalur persetujuan resmi membuka akses HTTPS, mengisolasi cache, dan mempertahankan TLS. Tidak ada konfigurasi npm permanen yang diubah. Cache dan log audit yang berhasil berada di direktori sementara.

## Metadata dan pin teknis

| Paket | Versi awal atau alternatif yang diperiksa | Pin yang diuji, tanggal publikasi UTC dan alasan |
| --- | --- | --- |
| Supabase SDK, runtime | `2.95.0`, 5 Feb 2026, Node >=20, set lengkap lima modul versi sama | `@supabase/supabase-js@2.119.2`, 19 Nov 2026, Node >=22, MIT. SDK stable dengan pembaruan Auth/Storage upstream, ESM/CJS dan deklarasi bawaan. Peer `@opentelemetry/api` bersifat opsional dan tidak diinstal. [Registry](https://registry.npmjs.org/@supabase%2Fsupabase-js) · [Release](https://github.com/supabase/supabase-js/releases/tag/v2.119.2) |
| PostgreSQL driver, runtime | `8.16.3`, 27 Jun 2025, Node >=16 | `pg@8.23.1`, 30 Sep 2026, Node >=16, MIT. ESM/CJS, optional `pg-cloudflare` ter-resolve, optional peer `pg-native` tidak diinstal. Lini ini mencakup penanganan error SCRAM yang lebih baru. [Registry](https://registry.npmjs.org/pg) · [Changelog](https://github.com/brianc/node-postgres/blob/master/CHANGELOG.md) |
| Tipe driver, development | `8.15.5`, 29 Jul 2025 | `@types/pg@8.23.1`, 17 Agu 2026, MIT. Diperlukan karena driver tidak menyediakan declarations sendiri. Dependencies `pg-types`, `pg-protocol`, `@types/node`; tanpa peer/engine khusus pada metadata versi. [Registry](https://registry.npmjs.org/@types%2Fpg) · [Sumber](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/pg) |
| Tipe Node, development | Baseline `24.13.1`, 5 Jun 2026. Alternatif lini 22 `22.20.7`, 25 Nov 2026, hanya telaah versi | `@types/node@22.16.0`, 1 Jul 2025, MIT. Selaras dengan minor runtime aktual. Dependency `undici-types@~6.21.0`. Vite meminta peer `^20.19.0 || >=22.12.0`; pin lulus server/frontend typecheck dan tes pada runtime aktual. [Registry](https://registry.npmjs.org/@types%2Fnode) · [Node 22](https://nodejs.org/docs/latest-v22.x/api/) |

Empat pin tidak ditandai deprecated pada metadata yang diperiksa. Tarball resmi HTTPS dengan SHA-512 registry dan pemasangan `npm ci` sesuai lockfile. Keempat pin tidak memiliki install lifecycle, dan runtime kandidat tidak memerlukan native binding. Laporan lockfile menandai `fsevents` legacy opsional sebagai satu-satunya entri yang memiliki install script. Semua lifecycle dimatikan. Binding platform build lama tersedia sebagai paket opsional. Verifikasi npm terhadap integritas lockfile dan inspeksi metadata tidak menggantikan audit source, signature verification independen, atau review provenance.

Integritas langsung set yang diuji.

| Paket | SRI |
| --- | --- |
| Supabase SDK | `sha512-4HvF4G2DwdqjmwPBpz9RHnXWfdK0wSkw4yBhxe64CdeF8gdxsTF9WZuHFuNWtQnHllq71ZDyAghr4Q8nC0m/NA==` |
| pg | `sha512-aL96AHANtWjPLDOLqnhx+ngp9+UK7ETEU8VJrDCGvsSSi/mGLcWYsS6Herg7lmaBJe4uwrfqsa7gTEFaSizDoQ==` |
| @types/pg | `sha512-fKVHpikPdg4GKks3JuLEhvwSyvwzF23hnabPy6DD8ljVbC7+6J5dQzdv4arV6jqq57djnMgs1HKBxX4P8aBI3A==` |
| @types/node | `sha512-B2egV9wALML1JCpv3VQoQ+yesQKAmNMBIAY7OteVrikcOcAkWm+dGL6qpeCktPjAv6N1JLnhbNiqS35UpFyBsQ==` |

## Advisory dan lisensi

`npm audit --json` terhadap kedua lockfile exit 1, masing-masing 17 entri terdampak (7 high, 10 moderate, 0 critical), 21 URL advisory unik. Tidak ada URL baru atau hilang. Seluruh path yang dilaporkan bertanda dev-only dalam lockfile. `--omit=dev` pada lockfile lengkap masih mengeluarkan laporan yang sama di npm ini. Audit ulang pada salinan proyeksi lockfile tanpa graph dev exit 0 pada keduanya, nol entri dilaporkan. Proyeksi memiliki 4 entri baseline dan 27 entri kandidat, termasuk root. Hasil ini terbatas pada advisori yang terdaftar saat audit.

| Entri high baseline, juga ada pada kandidat | Relevansi dan batas versi yang dilaporkan |
| --- | --- |
| Vite 8.0.16 (langsung) | Temuan launch-editor relevan untuk dev Windows. Rentang Vite 8.0.0–8.1.5. Verifikasi versi di luar rentang dan regresi build sebelum remediasi. [GHSA-587h-7wmj-h5pm](https://github.com/advisories/GHSA-587h-7wmj-h5pm) |
| brace-expansion 5.0.6 | DoS pada tooling glob. Advisory tertinggi yang dicatat mencapai versi sebelum 5.0.11; temuan moderate tambahan sebelum 5.0.12. [GHSA-qhr7-859c-m2p7](https://github.com/advisories/GHSA-qhr7-859c-m2p7) · [GHSA-q2hr-2g5m-vwhr](https://github.com/advisories/GHSA-q2hr-2g5m-vwhr) |
| browserslist 4.28.2 | Input konfigurasi build, rentang <=4.28.6. [GHSA-c83g-rgw3-j3cx](https://github.com/advisories/GHSA-c83g-rgw3-j3cx) · [GHSA-73wf-gq98-2v4g](https://github.com/advisories/GHSA-73wf-gq98-2v4g) |
| nanoid 3.3.12 | Jalur generator dengan ukuran invalid, rentang <3.3.18. [GHSA-2v37-7h3g-55p8](https://github.com/advisories/GHSA-2v37-7h3g-55p8) |
| postcss 8.5.15 | Pembacaan source map pada input CSS, high <=8.5.17 dan temuan moderate <=8.5.22. [GHSA-r28c-9q8g-f849](https://github.com/advisories/GHSA-r28c-9q8g-f849) · [GHSA-fxqj-rqcc-2cmp](https://github.com/advisories/GHSA-fxqj-rqcc-2cmp) |
| source-map-js 1.2.1 | DoS pada pemrosesan indexed maps, rentang >=1.0.0 <1.2.2. [GHSA-68fv-2mgg-jv7q](https://github.com/advisories/GHSA-68fv-2mgg-jv7q) |
| Zod 4.4.3 | Dependency tooling yang sudah ada, rentang <4.6.6. [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) |

Entri moderate berkaitan dengan minimatch, graph ESLint/typescript-eslint, dan baseline-browser-mapping. npm melaporkan perbaikan tersedia. Perubahan baseline, kompatibilitas perbaikan, dan eksposur aktual CI belum diuji. Input kredibel terkait temuan ini berada pada dev/build, misalnya konfigurasi, pola glob, CSS, dan source map dari perubahan yang diproses pipeline. Penilaian produksi statis tidak menyelesaikan risiko pemrosesan input tersebut. [Minimatch](https://github.com/advisories/GHSA-g3hv-75wg-m249) · [Baseline browser mapping](https://github.com/advisories/GHSA-w5vr-8v7q-w6rv)

Metadata lisensi entri yang ditambahkan adalah MIT dan ISC, dengan `pg-int8` serta `split2` berlisensi ISC. `tslib` tetap 0BSD dan dipakai juga oleh production graph kandidat. Tidak ada entri tanpa metadata lisensi dalam instalasi kandidat Windows. Baseline masih mencakup Apache-2.0, BSD, BlueOak, `caniuse-lite` CC-BY-4.0 dan Lightning CSS MPL-2.0. Review atribusi, NOTICE dan kewajiban distribusi artefak aktual bila paket tersebut didistribusikan. Lisensi proyek MIT tidak diubah.

## Isolasi, lockfile, dan bukti eksekusi

Salinan berada di `C:\Users\901137\AppData\Local\Temp\portfolio-deps-726d70edeec4433e98f8fa99e219ff7e` dengan subdirektori baseline, candidate, cache npm dan proyeksi production. Tidak ada env file, Git history, credential atau node_modules yang ditautkan. Instalasi memakai npm 11.15.0. Resolusi runtime dan dev lockfile, lalu `npm ci` dengan `--ignore-scripts`, masing-masing exit 0. Terpasang 185 paket Windows, tanpa mismatch atau paket wajib hilang. Lockfile baseline 207 entri dan kandidat 230 termasuk root. Kandidat menambah 23 entri, tanpa penghapusan, dan hanya mengganti versi `@types/node` 24.13.1 → 22.16.0 serta `undici-types` 7.18.2 → 6.21.0. `tslib` memakai versi sama dengan perubahan flag dev. Tidak terlihat duplikasi versi tambahan. Duplikasi baseline untuk Rolldown/binding, semver, ignore dan beberapa tipe tetap ada. Seluruh entri non-root resolved ke HTTPS registry resmi dengan SHA-512. SHA-256 lockfile sementara kandidat `478FB356C7726A80E1B157BC167ADC1F8005739C140B881FBABF665A59C96C55`.

| Tes yang dieksekusi | Hasil |
| --- | --- |
| `& ./node_modules/.bin/tsc.cmd -p tsconfig.server.json` | Exit 0 |
| `& ./node_modules/.bin/tsc.cmd -p tsconfig.smoke.json` | Exit 0. Config sementara memperluas config server yang ada, dengan file probe SDK/pg. Pemeriksaan tambahan full declaration dengan DOM dan tanpa `skipLibCheck` menghasilkan TS2430 pada WebAuthn upstream; kondisi tersebut di luar config server saat ini. Config proyek tidak diubah. |
| `node --experimental-strip-types --disable-warning=ExperimentalWarning dependency-smoke.ts` | Exit 0. ESM/CJS, dua client terisolasi, password rejection via injected fetch, keberadaan metode Auth, config pg tanpa koneksi, TLS config precedence, parser int8/bytea, dan native AES-GCM. |
| `& ./node_modules/.bin/eslint.cmd api server tests/auth`, `npm run lint`, `npm run build` | Masing-masing exit 0. Build Vite dengan jalur persetujuan. Aset kandidat byte-identik terhadap enam aset baseline build. HTML 1,15/0,57 kB, CSS 17,56/3,99 kB, JS 207,17/65,01 kB (raw/gzip), WebP 147,45 kB. |
| `node --experimental-strip-types --disable-warning=ExperimentalWarning --experimental-test-isolation=none --test tests/auth/bff.test.ts tests/auth/browser-boundary.test.ts tests/auth/owner-identity.test.ts` | Exit 0, 29 lulus. Marker Supabase/pg dan identitas privat tidak ditemukan di bundle. Scan dan graf impor membatasi pembuktian ke build ini. |
| Microsoft Edge headless, loopback, 390/768/1440 px | Exit 0. Homepage, konten utama, light/dark, dan anchor Projects lulus. Tidak teramati exception JavaScript atau request API. |

## Desain adapter yang diusulkan

Provider adapter server menerima input password dan mengembalikan outcome typed yang sudah direduksi. Pakai SDK penuh sesuai arsitektur yang disetujui. Graph membundel Auth, Storage, Realtime, Functions, dan PostgREST, juga Phoenix serta iceberg-js sebagai transitif. Hanya Auth dibutuhkan pada fase login. SDK penuh menambah jejak server dan cold-start belum diukur. Auth client yang lebih sempit memerlukan penilaian dukungan dan persetujuan terpisah. Gunakan instance request-scoped, injected fetch dengan deadline dan pembatalan, `persistSession:false`, `autoRefreshToken:false`, `detectSessionInUrl:false`. Tidak ada normal login dengan service role. Pakai `getUser` dan verifikasi claim/UUID sesuai kontrak sebelum menganggap identity verified. Pemeriksaan tipe dan smoke mengonfirmasi keberadaan `getClaims`, MFA challenge/verify/AAL, recovery email/verifyOtp, refresh dan signOut. Perilaku provider live, revoke dan AAL2 belum diverifikasi. Provider token tetap server-only. [Supabase client](https://supabase.com/docs/reference/javascript/initializing) · [Get user](https://supabase.com/docs/reference/javascript/auth-getuser)

Repository Auth menggunakan `SELECT * FROM api.lookup_owner_identity($1::text)` dengan input username ternormalisasi dan parameter binding. Terapkan timeout koneksi, query serta `statement_timeout`, dan release/rollback di semua jalur. PostgreSQL UUID dibawa sebagai string kanonik. Parser text int8 default menghasilkan string; validasi format/range nonnegatif sebelum konversi ke bigint. Uji smoke mencakup 9007199254740993 dan 9223372036854775807. Jangan mengubah parser global. Parser text bytea menghasilkan Buffer. Validasi type/format/ukuran 32–283, salin dengan `Buffer.from` untuk menghindari alias, lalu teruskan ke crypto. Smoke menguji empty, maksimum, tipe keliru dan mutasi. Tidak ada sambungan database baru pada fase ini. [Parameter binding](https://node-postgres.com/features/queries) · [Driver data types](https://node-postgres.com/features/types)

Pemisahan role dan pool Auth/CMS/proyeksi tetap berlaku. Gunakan konfigurasi host/port/database terstruktur dan SSL eksplisit, CA yang sesuai, `rejectUnauthorized:true` dan hostname verification bawaan. Opsi SSL dalam DSN dapat mengganti object SSL, terbukti pada konstruksi client. Driver juga memberi peringatan bahwa alias SSL saat ini bisa berubah pada major mendatang. Jangan mengandalkan `sslmode=require` untuk jaminan hostname. Supavisor transaction pooler memakai transaksi pendek, tanpa named prepared statements atau asumsi session state persisten. Session pooler atau direct sesuai kebutuhan transaksi pinning/sesi dan jaringan. Kapasitas pool, TLS handshake, akses custom least-privilege role, dan profil serverless perlu uji hosted tersendiri. [node-postgres TLS](https://node-postgres.com/features/ssl) · [Supabase connection modes](https://supabase.com/docs/guides/database/connecting-to-postgres)

## Usulan instalasi 05C.2B

Perintah berikut mereproduksi set yang diuji. Eksekusi di workspace utama memerlukan persetujuan setelah gate advisory. Tambahkan `--cache <direktori-sementara>` bila cache harus tetap terisolasi.

```powershell
npm install --save-exact --save-prod '@supabase/supabase-js@2.119.2' 'pg@8.23.1' --package-lock-only --ignore-scripts --no-audit --no-fund --offline=false
npm install --save-exact --save-dev '@types/pg@8.23.1' '@types/node@22.16.0' --package-lock-only --ignore-scripts --no-audit --no-fund --offline=false
npm ci --ignore-scripts --no-audit --no-fund --offline=false
```

Simpan salinan byte manifest/lockfile sebelum perubahan. Tinjau diff dua runtime pins, satu dev pin baru dan satu penggantian pin Node, 230 entri dengan delta di atas. Jika baseline diremediasi, hasil lockfile tersebut harus di-resolve dan diuji lagi. Rollback yang diusulkan mengembalikan manifest/lockfile dari salinan yang terverifikasi dan memasang ulang baseline dengan `npm ci --ignore-scripts` setelah otorisasi. Pascainstalasi jalankan audit, `npm ls --all`, smoke, strict server typecheck, lint, build, 29 tes, scan bundle, dan tes adapter terhadap PostgreSQL disposable. Jaga Auth disabled serta hak lookup sempit. Gate hosted terpisah.

File proyek baru hanya laporan ini. Manifest, lockfile, node_modules utama dan kelima migrasi tidak ditulis selama pengujian. Empat blob migrasi awal masih cocok. Migrasi kelima untracked dan diperiksa dari working tree. Tidak ada apply migrasi baru atau rerun disposable DB pada fase ini. Bukti database Phase 05C.1 tetap merupakan bukti fase sebelumnya.
