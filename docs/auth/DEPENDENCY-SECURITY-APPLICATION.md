# Phase 05C.2R.2 — Penerapan remediasi keamanan dependensi

Tanggal: 27 November 2026. Hanya konfigurasi B yang diterapkan. Tidak ada perubahan source frontend/backend, konfigurasi autentikasi, atau migrasi.

## Pemulihan dan kesiapan rollback

- Branch `redesign/portfolio-v2` dan HEAD `c0708721905eb3b578ba141b02efb0cf560d2310` sesuai ekspektasi.
- Sebelum perubahan, `package.json` dan `package-lock.json` tidak memiliki diff. Node `v22.16.0`, npm `11.15.0`, dan `npm ls --depth=0` menunjukkan instalasi baseline yang sesuai. Tidak ditemukan indikasi resolusi atau instalasi parsial dari eksekusi sebelumnya.
- Sebelum perubahan, working tree sudah berisi perubahan dan file untracked lain. Semua dipertahankan.
- Salinan rollback byte-identik disiapkan di `C:\Users\901137\AppData\Local\Temp\portfolio-05c2r2-backup-25d343c45aba45f287dddd6007ee16b7`. SHA-256 awal: `package.json` `584B39B3095DC767C2B833C0DDD3B33307F9F8F49A8655E4E3CAEBC5EB9072C1`, `package-lock.json` `E12B8378AE47C95ECFF980C36EFF1F7B48E2D1AD49B93F2CEB19E991C8F00521`. Rollback: pulihkan dua berkas dari salinan itu, lalu jalankan `npm ci --ignore-scripts` dengan registry/TLS yang sama setelah persetujuan pemilik.

## Perubahan dan hasil audit

Pin `devDependencies` yang diterapkan:

| Paket | Sebelum | Sesudah |
| --- | --- | --- |
| `vite` | `^8.0.12` (terpasang `8.0.16`) | `8.1.6` |
| `eslint` | `^10.3.0` (terpasang `10.4.1`) | `10.15.0` |
| `typescript-eslint` | `^8.59.2` (terpasang `8.60.1`) | `8.74.0` |

Lockfile configuration B berisi 199 entri, dengan 10 entri ditambahkan, 18 dihapus, dan 58 versi berubah — cocok dengan bukti konfigurasi B. Resolusi perbaikan meliputi `brace-expansion@5.1.0`, `browserslist@4.29.6`, `nanoid@3.3.20`, `postcss@8.5.34`, `source-map-js@1.2.4`, `zod@4.6.7`, `minimatch@11.0.9`, dan `baseline-browser-mapping@2.11.40`. React/React DOM `19.2.7`, TypeScript `6.0.3`, React Compiler `1.0.0`, plugin React `6.0.2`, dan runtime Node tetap. Tidak ada Supabase SDK, `pg`, atau dependency autentikasi tambahan.

Registry efektif `https://registry.npmjs.org/` dan strict TLS aktif. Audit baseline penuh melaporkan 17 paket terdampak: 7 high, 10 moderate, 0 critical. Sesudah resolusi dan sebelum instalasi, `npm audit --ignore-scripts --offline=false --json` dan `npm audit --omit=dev --ignore-scripts --offline=false --json` masing-masing exit 0 dengan 0 temuan. Pemindaian advisori tambahan pada dependency langsung juga berubah dari lima temuan Vite baseline menjadi `[]` pada kandidat. Audit ulang pascainstalasi, penuh dan `--omit=dev`, tetap nol temuan.

## Verifikasi

- `npm ci --ignore-scripts --no-audit --no-fund --offline=false` berhasil; kemudian `npm ls --depth=0` cocok dengan pin.
- `tsc -p tsconfig.server.json`, `eslint api server tests/auth`, dan `npm run lint` lulus.
- Suite BFF, browser boundary, dan owner identity: **29/29 tes lulus**.
- `npm run build` lulus dengan Vite `8.1.6`, 47 modul ditransformasi. React Compiler tetap aktif: konfigurasi `reactCompilerPreset()` terverifikasi dan output JS berisi 32 marker `memo_cache_sentinel`.
- HTML, JS, CSS, dan WebP hasil build SHA-256-nya cocok dengan baseline terdokumentasi; tidak ada perubahan aset frontend yang tidak terjelaskan.
- Regresi browser pada preview lokal lulus di viewport CSS **390, 768, dan 1440 px**: konten/anchor Projects dan tema Light/Dark/System berfungsi, tidak ada overflow horizontal atau error JavaScript/console.
- Kelima migrasi tetap cocok dengan checksum sebelumnya:
  - `20261127000100_core_schema.sql` — `7099BF99FE4FA5B04FB04A26CC039BB8C464382DA657C3F8C148641862911B22`
  - `20261127000200_database_security.sql` — `2C1A2BAA2F0E762598D19DD7DE3EE7B8C6FB61452C398B04E70BCE549BCF57AB`
  - `20261127000300_profile_publication.sql` — `1756EBAD50A8C3FFE3D67F3FEB540CE4BE7C86BA7BF1A02DA79427117A52222C`
  - `20261127000400_storage_foundation.sql` — `6D65298DD0308547005AE40447F2D3A04F7361F263BA6CD37F06849272D04A60`
  - `20261127000500_owner_identity_locator.sql` — `7C7C2FC5CA247248C6EC626A37CF15CBB20AF8D6027D89CE6027DD6C348E3C89`
- Autentikasi, provider, dan database tetap `disabled`. Tidak ada koneksi Supabase, migrasi, staging, commit, push, merge, atau deploy.

## Integritas dan keputusan fase

Perubahan yang dibuat pada fase ini terbatas pada `package.json`, `package-lock.json`, dan laporan ini. File yang sebelumnya sudah diubah/untracked tidak disentuh; output build berada di direktori ignored. Tidak ada blocker verifikasi lokal yang tersisa.

**GO — Phase 05C.2R.2 selesai.** Perubahan tetap lokal dan menunggu persetujuan pemilik sebelum fase berikutnya. Hosted integration dan aktivasi autentikasi tidak termasuk atau diverifikasi pada fase ini.
