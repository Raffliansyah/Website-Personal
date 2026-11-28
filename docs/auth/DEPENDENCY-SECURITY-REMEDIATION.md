# Phase 05C.2R.1 — Remediasi keamanan dependensi

Riset 27 November 2026. A adalah baseline. B hanya memuat remediasi tooling. C menambahkan empat pin Auth dan tipe Node yang telah dievaluasi pada 05C.2A. Manifest, lockfile, instalasi dan artefak workspace utama dipertahankan. Ketiga salinan berada di `C:\Users\901137\AppData\Local\Temp\portfolio-remediation-03a26ecea7ce4dfda3f7c0650abab3c3` dan menggunakan cache terisolasi.

## Baseline dan hasil audit

Node 22.16.0, npm 11.15.0, React/React DOM 19.2.7, TypeScript 6.0.3, Vite 8.0.16, React plugin 6.0.2, React Compiler 1.0.0, ESLint 10.4.1, typescript-eslint 8.60.1 dan @types/node 24.13.1. Metadata didapat dari registry npm resmi HTTPS dan GitHub Advisory API melalui izin akses jaringan. Strict TLS aktif. Registry tidak diubah.

| Audit penuh npm | Critical | High | Moderate | Low | Entri | URL advisory unik | Exit |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A | 0 | 7 | 10 | 0 | 17 | 21 | 1 |
| B | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| C | 0 | 0 | 0 | 0 | 0 | 0 | 0 |

Baseline memiliki sembilan paket dengan advisory langsung pada paket tersebut dan delapan metavulnerability. Dari sembilan paket, hanya Vite merupakan dependency langsung proyek. ESLint dan typescript-eslint merupakan dependency langsung proyek yang dilaporkan sebagai metavulnerability. Seluruh node terdampak berada di tooling dev/build. B menghapus semua 21 URL advisory dari hasil audit. C tidak memperkenalkan temuan. Audit aktif pada registry ini adalah snapshot, sehingga ulangi pada checkpoint instalasi.

## Advisory dan pemilihan perbaikan

| Paket baseline | Advisory resmi, severity dan versi pertama yang diperbaiki pada lini relevan | Perbaikan teruji pada B/C |
| --- | --- | --- |
| Vite 8.0.16 | Vite 8.0.0–8.1.5. CVE-2026-112942 high, CVE-2026-112943 dan CVE-2026-112944 moderate terkait launch-editor. CVE-2026-112945 low terkait custom middleware. CVE-2026-112946 moderate terkait file serving pada non-Windows. Semua diperbaiki pada 8.1.6 untuk lini ini. [112942](https://github.com/advisories/GHSA-587h-7wmj-h5pm) · [112943](https://github.com/advisories/GHSA-698v-4r3x-3vcv) · [112944](https://github.com/advisories/GHSA-r825-w8mm-5pxw) · [112945](https://github.com/advisories/GHSA-9jrq-w75r-8gcw) · [112946](https://github.com/advisories/GHSA-rq7h-c2jc-7f22) | 8.1.6 |
| brace-expansion 5.0.6 | CVE-2026-13149, 14257, 69152, 102276, dan 102278 high. Batas perbaikan berturut-turut 5.0.7, .8, .9, .10, .11. CVE-2026-102277 moderate diperbaiki pada 5.0.12. Rentang lini relevan mulai 3.0.0 atau 4.0.0 dan berakhir sebelum versi patched masing-masing. [13149](https://github.com/advisories/GHSA-3jxr-9vmj-r5cp) · [14257](https://github.com/advisories/GHSA-mh99-v99m-4gvg) · [69152](https://github.com/advisories/GHSA-rgw5-rvv9-x895) · [102276](https://github.com/advisories/GHSA-6j4f-fj2g-mc7p) · [102278](https://github.com/advisories/GHSA-qhr7-859c-m2p7) · [102277](https://github.com/advisories/GHSA-q2hr-2g5m-vwhr) | 5.1.0 |
| browserslist 4.28.2 | CVE-2026-73089 dan CVE-2026-73088 high, <=4.28.6, diperbaiki 4.28.7. [73089](https://github.com/advisories/GHSA-c83g-rgw3-j3cx) · [73088](https://github.com/advisories/GHSA-73wf-gq98-2v4g) | 4.29.6 |
| nanoid 3.3.12 | CVE-2026-67214 dan CVE-2026-67213 high, <3.3.16 dan <3.3.18 pada lini 3. Patch minimum gabungan 3.3.18. [67214](https://github.com/advisories/GHSA-28wg-ghj8-5hjv) · [67213](https://github.com/advisories/GHSA-2v37-7h3g-55p8) | 3.3.20 |
| postcss 8.5.15 | CVE-2026-73646 high <=8.5.17, patched 8.5.18. CVE-2026-69153 moderate <=8.5.22, patched 8.5.23. [73646](https://github.com/advisories/GHSA-r28c-9q8g-f849) · [69153](https://github.com/advisories/GHSA-fxqj-rqcc-2cmp) | 8.5.34 |
| source-map-js 1.2.1 | CVE-2026-93749 high, >=1.0.0 <1.2.2, patched 1.2.2. [93749](https://github.com/advisories/GHSA-68fv-2mgg-jv7q) | 1.2.4 |
| zod 4.4.3 | CVE-2023-54404 high <4.6.6, patched 4.6.6. [54404](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) | 4.6.7 |
| minimatch 10.2.5 | CVE-2026-118764 moderate, >=7.0.0 <11.0.1, patched 11.0.1. Parent upgrade mengikuti range upstream. [118764](https://github.com/advisories/GHSA-g3hv-75wg-m249) | 11.0.9 |
| baseline-browser-mapping 2.10.34 | CVE-2026-45819 moderate, >=2.0.0 <2.11.0, patched 2.11.0. [45819](https://github.com/advisories/GHSA-w5vr-8v7q-w6rv) | 2.11.40 |

### Jalur dependency dan paparan

- Vite adalah dev dependency langsung. Temuan launch-editor memerlukan jalur dev yang memproses permintaan editor dan terkait perilaku Windows/editor. Advisory custom middleware bergantung pada middleware dev yang relevan. Advisory filesystem non-Windows relevan bagi lingkungan dev lain. Vite static output tidak menyediakan dev middleware tersebut. Patch 8.1.6 adalah rilis pertama yang memperbaiki lini 8.0–8.1, memenuhi Node ^20.19 atau >=22.12, dan terpasang dengan npm 11.15.0. [Vite 8.1.6](https://github.com/vitejs/vite/releases/tag/v8.1.6)
- `vite → postcss → nanoid/source-map-js` dan `vite → postcss`. Eksposur PostCSS memerlukan CSS/source map yang diproses. source-map-js melibatkan indexed source maps. Nanoid melibatkan parameter ukuran yang tidak valid pada generator relevan. Risiko berada pada tooling yang memproses input, terutama CI dan build dari perubahan yang belum dipercaya, lintas OS. Perbaiki resolusi PostCSS dan parser/generator transitif dalam range parent.
- `@babel/core → @babel/helper-compilation-targets → browserslist → baseline-browser-mapping`, dengan jalur lain yang memiliki prefix `eslint-plugin-react-hooks → @babel/core`. Risikonya input query atau konfigurasi target yang memicu resource exhaustion atau terminasi. Berlaku pada build/lint Windows dan CI. Perbarui versi kompatibel dalam lockfile.
- `eslint → minimatch` dan `eslint → @eslint/config-array → minimatch`. Jalur typescript-eslint menuju `typescript-estree → minimatch` melewati salah satu route berikut: langsung ke typescript-estree, parser, utils, eslint-plugin → utils, eslint-plugin → type-utils, atau eslint-plugin → type-utils → utils. Semua jalur minimatch menerus ke brace-expansion. Pola glob yang diproses menjadi prasyarat DoS. Bisa memengaruhi lint Windows dan CI lintas OS. Mitigasi adalah parent yang secara resmi menerima minimatch 11, diikuti resolusi transitive dalam range, tanpa override versi mayor.
- `eslint-plugin-react-hooks → zod`. Advisory membutuhkan input koleksi oversized yang diteruskan ke validasi terkait. Di repositori ini jalurnya melalui tooling lint, dengan eksekusi pada Windows dan CI. Zod 4.6.7 memenuhi range parent, tanpa dependency langsung baru.
- Delapan metavulnerability moderate mencakup ESLint, @eslint/config-array, typescript-eslint dan lima paket scope TypeScript ESLint: eslint-plugin, parser, type-utils, typescript-estree dan utils. Graf di atas menjelaskan jalur minimatch yang mendasarinya. Dua entri moderate langsung pada paket transitive adalah minimatch dan baseline-browser-mapping. Semua teratasi dalam B.

## Perubahan lockfile dan kebijakan instalasi

B mem-pin tiga dev parent: Vite 8.1.6 (MIT), ESLint 10.15.0 (MIT), typescript-eslint 8.74.0 (MIT). ESLint baru mendukung Node ^20.19 atau ^22.13 atau >=24. typescript-eslint 8.74.0 menerima Node 22 dan TS 6.0.3. Perubahan transitive memakai range yang dideklarasikan parent, dengan hasil versi tepat pada tabel. Plugin React 6.0.2, compiler 1.0.0, React 19.2.7, TS 6.0.3, Babel dan Lightning CSS 1.32.0 tetap. [Registry Vite](https://registry.npmjs.org/vite/8.1.6) · [Registry ESLint](https://registry.npmjs.org/eslint/10.15.0) · [Registry typescript-eslint](https://registry.npmjs.org/typescript-eslint/8.74.0)

| Delta | A → B | B → C |
| --- | --- | --- |
| Lockfile termasuk root | 207 → 199 | 199 → 227 |
| Added / removed / versi berubah | 10 / 18 / 58 | 28 / 0 / 2 |
| Instalasi Windows | 161 → 167 | 167 → 195 |
| Runtime langsung | React dan DOM tetap | Tambah Supabase SDK 2.119.2 dan pg 8.23.1 |
| Dev langsung | Tiga pin tooling, tipe Node tetap 24.13.1 | Tambah @types/pg 8.23.1 dan ganti @types/node ke 22.16.0 |

Churn A→B mengikuti keluarga parent. Vite menggabungkan rolldown duplikat 1.0.3 dan 1.1.0 ke 1.1.8, mengganti binding opsional 14 platform termasuk Windows x64, dan menggeser OXC types, WASM/EMNAPI/tybys serta picomatch pada graph bundler. ESLint mengganti keluarga @eslint, file-entry-cache, flat-cache, flatted dan keyv, menambah paket cacheable/keyv dan menghapus json-buffer. TypeScript ESLint menyelaraskan paket scope ke 8.74.0 dan transitif ignore/semver. Browserslist menggeser caniuse-lite, electron-to-chromium, node-releases serta update-browserslist-db. Perubahan bersama mencakup tslib 2.9.1 dan @isaacs/nonrecursive-glob-match. C menambah lima salinan tslib 2.8.1 yang dipin oleh modul Supabase, dengan tslib 2.9.1 tetap dipakai tooling. Perubahan versi B→C adalah @types/node dan undici-types 7.18.2 → 6.21.0. Peer optional pg-native dan OpenTelemetry tidak dipasang.

Sumber resolved non-root adalah registry npm HTTPS dengan SHA-512. Instalasi memakai `npm ci --ignore-scripts`, tanpa override, force atau legacy-peer-deps. Script install yang tercatat adalah fsevents opsional historis. Binding Windows teruji melalui build. Metadata lisensi A→B mencakup MIT, Apache-2.0, BlueOak-1.0.0, ISC, CC-BY-4.0, BSD-3-Clause dan 0BSD. C menambah MIT, ISC dan 0BSD. Lisensi proyek tetap MIT. Review notice dan atribusi mengikuti artefak yang benar-benar didistribusikan. Metadata, npm integrity dan build tidak membuktikan audit source atau provenance independen.

SHA-256 lockfile sementara A `E12B8378AE47C95ECFF980C36EFF1F7B48E2D1AD49B93F2CEB19E991C8F00521`, B `C7253A5739FF941C8A320825A037487C85CBFB216B81DF524AEAE315984777DF`, C `E9C72F0ACC51B49FFB02526E19ECC39B98B12C1A1A7256CD110A704B21C58B9E`. Semua versi terpasang cocok dengan path lockfile yang berlaku pada Windows. Tidak ditemukan paket wajib hilang, mismatch, atau warning engine/peer saat resolve dan install.

Entri optional di lockfile A/B/C berjumlah 48/33/34. Jumlah nama dengan lebih dari satu versi adalah 21/4/5. B mempertahankan versi ganda eslint-visitor-keys, ignore, semver, dan hookified. C menambah versi kedua tslib. Jumlah optional yang benar-benar terpasang bergantung pada platform.

## Scope produksi dan verifikasi runtime

Audit literal `npm audit --omit=dev` pada npm 11.15.0 exit 0 untuk A/B/C. Ini berbeda dari catatan 05C.2A. Penyebab historis tidak terverifikasi, tetapi hasil saat ini konsisten dengan penandaan `dev` di lockfile, audit proyeksi production-only, dan `npm ls --omit=dev --all` exit 0. Graph production A/B berisi React, React DOM dan scheduler. Graph production C juga berisi Supabase dan pg, yang tetap server-only pada desain saat ini. Full audit menjadi gate karena tooling dev dipakai saat build. Proyeksi hanya memfilter entri dev berdasarkan graph lockfile. Aset build menguji apa yang dikirim ke browser, dengan cakupan yang berbeda dari graph paket server.

Audit proyeksi exit 0 untuk A/B/C. Instalasi production terpisah dengan `npm ci --omit=dev --ignore-scripts --no-audit --no-fund --offline=false` terhadap lockfile asli masing-masing exit 0 dan memasang 3/3/30 paket. Pemeriksaan graph terpasang `npm ls --omit=dev --all --json` exit 0 pada ketiganya.

| Pemeriksaan terisolasi | A | B | C |
| --- | --- | --- | --- |
| `npm ci --ignore-scripts --no-audit --no-fund --offline=false` | Exit 0 | Exit 0 | Exit 0 |
| `tsc -p tsconfig.server.json`, ESLint server, `npm run lint` | Baseline metadata | Semua exit 0 | Semua exit 0 |
| Suite 29 tes Node | Bukti fase sebelumnya | 29/29, exit 0 | 29/29, exit 0 |
| `npm run build` | Aset referensi 05C.1 | Exit 0, 2,83 detik Vite | Exit 0, 1,48 detik Vite |
| SDK/pg smoke dengan transport sintetis | — | — | Exit 0, termasuk ESM/CJS, AES-GCM, int8 melampaui MAX_SAFE_INTEGER, bytea 283 byte, client/pool konstruksi saja |
| Edge headless 390/768/1440 px | Referensi | Lulus | Lulus |

Perintah server memakai `& ./node_modules/.bin/tsc.cmd -p tsconfig.server.json` dan `& ./node_modules/.bin/eslint.cmd api server tests/auth`. Suite memakai `node --experimental-strip-types --disable-warning=ExperimentalWarning --experimental-test-isolation=none --test tests/auth/bff.test.ts tests/auth/browser-boundary.test.ts tests/auth/owner-identity.test.ts`. Smoke memakai `node --experimental-strip-types --disable-warning=ExperimentalWarning dependency-smoke.ts` serta `tsc -p tsconfig.smoke.json` yang mewarisi konfigurasi server dan memasukkan probe. Auth tetap disabled, tanpa penerbitan sesi atau cookie dan tanpa request provider sungguhan.

Diagnostik tambahan TypeScript 6.0.3 dengan `lib: ["ES2023","DOM"]` dan `skipLibCheck:false` kembali menghasilkan TS2430 pada `@supabase/auth-js/dist/module/lib/webauthn.dom.d.ts` di interface `PublicKeyCredentialFuture<T>`, terkait tipe `toJSON()` dan `largeBlob`. Typecheck terhadap kontrak server-only dan probe SDK lulus dengan konfigurasi existing. Perbaikan upstream kompatibel belum terverifikasi. Jangan mengimpor SDK ke frontend atau melemahkan strictness saat adapter dibuat. [Sumber WebAuthn SDK](https://github.com/supabase/supabase-js/blob/v2.119.2/packages/core/auth-js/src/lib/webauthn.dom.ts)

Vite B/C memakai `react()` lalu Babel dengan `reactCompilerPreset()` dari konfigurasi asli. Kedua build menghasilkan enam file byte-identik dengan aset A, transformasi 47 modul, dan 32 marker `react.memo_cache_sentinel` dalam JS. Tidak ada warning build pada eksekusi terverifikasi. Ukuran raw/gzip HTML 1,15/0,57 kB, CSS 17,56/3,99 kB, JS 207,17/65,01 kB, serta WebP 147,45 kB. JS `index-DmTNi9V4.js` SHA-256 `C8F1B63C17C14230E8CF84BCBED11E29D4BA151C8811BDF03D4AC059C365C637`. CSS `index-BwpPHLwb.css` SHA-256 `78086A72ECE5602BE195553C620439AF1CCDE08523F90A2A1253DE7BF8554D16`. WebP `profile-C_cpeO4V.webp` SHA-256 `92456A30C5557A175A09D51A362135C855A6D540B54665A8685B2E5D6C8B4F3E`. HTML SHA-256 `A6209F3FA6838F33EA0BDF826ED4367E94600E1679E2E7E1349756775736F50A`.

Browser membandingkan teks, anchor, ukuran section utama dan overflow pada tiga viewport, serta menguji light, dark, system dan perubahan preferensi OS. Pembacaan layout awal berbeda ketika diambil sebelum font stabil, walaupun aset byte-identik. Pengulangan menggunakan kondisi font eksternal diblokir secara konsisten dan menunggu font/layout siap. Tidak ditemukan perbedaan layout terukur, exception, atau request API. Cakupan browser tidak mencakup pemuatan font eksternal. Scan marker Supabase/pg dan graf impor lulus untuk bundle ini. Cakupan ini terpisah dari audit menyeluruh paket atau deploy preview.

## Proposal checkpoint

Setelah persetujuan 05C.2R.2, simpan salinan byte manifest dan lockfile ke lokasi yang aman. Tetapkan cache npm sementara dan pertahankan TLS. Perintah B yang diuji:

```powershell
npm install --save-dev --save-exact vite@8.1.6 eslint@10.15.0 typescript-eslint@8.74.0 --package-lock-only --ignore-scripts --no-audit --no-fund --offline=false
npm update brace-expansion browserslist nanoid postcss source-map-js zod minimatch baseline-browser-mapping --package-lock-only --ignore-scripts --no-audit --no-fund --offline=false
npm ci --ignore-scripts --no-audit --no-fund --offline=false
npm audit --ignore-scripts --offline=false --json
```

Tinjau diff dan cocokkan versi serta jumlah 199 entri dengan bukti B. Jika registry menghasilkan graph berbeda, verifikasi ulang sebelum menerima lockfile. Ulangi audit penuh, typecheck, lint, build, suite 29 tes, perbandingan artefak dan browser. Rollback memakai backup byte manifest/lockfile lalu `npm ci --ignore-scripts` setelah persetujuan. Rollback memulihkan graph baseline dengan temuan yang tercatat.

Setelah checkpoint B disetujui dan diverifikasi, proposal C untuk 05C.2B memakai pin sebelumnya. Node type alignment tetap terpisah dari remediasi.

```powershell
npm install --save-prod --save-exact '@supabase/supabase-js@2.119.2' 'pg@8.23.1' --package-lock-only --ignore-scripts --no-audit --no-fund --offline=false
npm install --save-dev --save-exact '@types/pg@8.23.1' '@types/node@22.16.0' --package-lock-only --ignore-scripts --no-audit --no-fund --offline=false
npm ci --ignore-scripts --no-audit --no-fund --offline=false
```

Ulangi audit penuh dan uji spesifik SDK/pg. Tidak ada adapter produksi, migrasi, SQL role, issuer hosted atau autentikasi aktif yang menjadi bagian dari proposal dependensi.

**GO untuk proposal 05C.2R.2**, menunggu persetujuan eksplisit. Seluruh temuan audit penuh saat ini teratasi pada dua konfigurasi yang diuji. Risiko sisa mencakup perubahan data advisory atau hasil resolusi registry, mismatch deklarasi DOM SDK jika kelak masuk konteks browser, dan kompatibilitas deployment/hosted yang belum diuji. **05C.2B tetap HOLD** sampai checkpoint remediasi lokal disetujui, dijalankan dan diverifikasi, serta instalasi kandidat mendapat persetujuan tersendiri.
