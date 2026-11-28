# Phase 05C.1 — Fondasi identitas owner

## Skema dan lookup

Migrasi `20261127000500_owner_identity_locator.sql` menambah `locator_envelope bytea` dan `locator_key_id text` ke `private.admin_account`. SHA-256 `7C7C2FC5CA247248C6EC626A37CF15CBB20AF8D6027D89CE6027DD6C348E3C89`. Owner aggregate yang sudah ada menjaga single-owner dan FK ke `auth.users(id)` dalam satu baris. Tabel locator terpisah akan menambah join dan koordinasi aktivasi tanpa manfaat saat ini. Format version tersimpan di envelope. Timestamp khusus locator ditunda. Operator kelak harus memperbarui `updated_at` sesuai prosedur perubahan owner.

Kedua kolom harus hadir bersama atau sama-sama null. Owner disabled lama dapat memiliki keduanya null. Owner enabled wajib memiliki pasangan non-null, envelope versi 1 berukuran 32–283 byte, dan key ID ASCII lowercase 1–32 karakter dengan pola `^[a-z0-9][a-z0-9_-]{0,31}$`. Jika database yang akan di-upgrade memiliki owner enabled tanpa locator, migrasi gagal dan transaksi rollback. Rencana upgrade hosted harus menilai kondisi awal dan menyetujui disable/revoke sebelum apply bila diperlukan. Default disabled dan kaitannya dengan `disabled_at` tetap berlaku. SQL memvalidasi struktur saja. Decrypt terautentikasi, pemeriksaan identitas provider dan otorisasi operator merupakan syarat terpisah.

`api.lookup_owner_identity(text)` mengembalikan nol atau satu baris dengan `owner_id, auth_user_id, owner_epoch, locator_envelope, locator_key_id`. Input SQL sudah harus ternormalisasi. Normalizer server menolak karakter selain ASCII printable sebelum trim spasi ASCII dan lowercase. Hasil harus cocok dengan pola DB `^[a-z0-9][a-z0-9_.-]{2,63}$`. Tab, newline, karakter tak terlihat, confusable dan truncation ditolak. SQL tidak memiliki dynamic query atau lookup email plaintext.

Fungsi SECURITY DEFINER dimiliki `portfolio_auth_owner` dengan `search_path=pg_catalog, pg_temp` dan relasi schema-qualified. Owner fungsi memperoleh SELECT tujuh kolom yang diperlukan. Kebijakan SELECT membaca owner enabled saja di bawah FORCE RLS. `auth_session_login` memperoleh USAGE pada api dan EXECUTE pada signature tersebut, tanpa raw table access. PUBLIC, anon, authenticated, service_role, role proyeksi dan CMS tidak dapat menjalankan lookup. CREATE schema sementara dan opsi SET role migrator dicabut. Enam role yang sudah ada tetap NOLOGIN. Tidak ada perubahan pada kebijakan CMS, sesi, dan publikasi. [PostgreSQL SECURITY DEFINER](https://www.postgresql.org/docs/17/sql-createfunction.html) · [Row Security](https://www.postgresql.org/docs/17/ddl-rowsecurity.html)

## Envelope dan plaintext

Layout byte tetap `version:u8 | nonce:12 | tag:16 | ciphertext:3..254`. Key ID tersimpan terpisah dan diikat ke AAD. AAD adalah array JSON kanonik yang dienkode UTF-8 oleh Node dengan urutan `["portfolio-owner-email-locator",1,environment,ownerUuid,authUuid,keyId]`. UUID menggunakan bentuk lowercase bertanda hubung. Binding UUID dan environment mencegah substitusi antar-owner, akun provider dan environment. Username serta epoch dapat berubah tanpa mengganti envelope. Deployment pada environment yang sama harus menggunakan key yang sesuai dengan batas isolasi deployment yang disetujui.

Gunakan AES-256-GCM dengan key ring khusus locator. Encrypt hanya memakai ID aktif dan nonce 96 bit acak. Decrypt menerima key aktif dan key sebelumnya yang masih diizinkan. Key 32 byte disalin dari injeksi server. Key hilang, key ID tidak dikenal, format invalid, atau binding/tag berbeda gagal dengan error generik. Pada rotasi mendatang, operator mengonfigurasi key baru, decrypt dan encrypt ulang melalui jalur operator setelah pemeriksaan identity dan CAS, lalu pensiunkan key lama setelah verifikasi. Jika key bocor, disable dan revoke sebagai bagian dari respons insiden. Jangan bagikan key dengan token provider, digest sesi, CSRF, limiter atau tiket. [Node Crypto](https://nodejs.org/docs/latest-v22.x/api/crypto.html)

Alamat dibatasi 254 byte ASCII dan divalidasi sebagai alamat dot-atom dengan domain DNS. Cakupan alamat internasional atau format khusus menunggu persetujuan jika diperlukan. Simpan plaintext hanya sesaat di pemanggil server, tanpa cache, persistence atau logging. Buffer sementara diisi nol sebisa mungkin, tetapi string JavaScript dan salinan runtime tidak dapat dijamin terhapus dari memori. BFF saat ini tidak memakai utility ini dan tidak membaca key locator. Supabase Auth tetap otoritas password.

## Provisioning dan perubahan identitas

Usulan operator berikutnya adalah memverifikasi email dan UUID pada project yang tepat, membuat atau mempertahankan owner disabled, mengenkripsi locator dengan key dedicated, menulis pasangan envelope melalui jalur operator terbatas, dan memverifikasi kesiapan MFA serta recovery sebelum enable. Tidak ada endpoint operator atau grant UPDATE kepada Auth caller di fase ini.

Perubahan email menunggu verifikasi provider dan kontinuitas Auth UUID. Operator kelak memasang barrier recovery/revocation yang durable dan menaikkan epoch, mencabut sesi dan flow lama, lalu menjalankan perubahan di provider di luar transaksi DB. Setelah hasil provider terverifikasi, simpan envelope baru secara atomik dengan penguncian owner dan perbandingan epoch, catat audit minimum, lalu buka barrier. Hasil ambigu mempertahankan barrier sampai pemeriksaan operator. Jangan memulihkan ciphertext lama sampai provider juga terbukti kembali ke identitas sebelumnya. Audit existing memiliki allowlist, termasuk `auth.owner_disabled` dan `auth.session_revoked`. Event perubahan locator memerlukan kontrak terpisah. Audit tidak mencatat email, key atau ciphertext.

Login di fase mendatang harus recheck owner enabled, owner UUID, Auth UUID, epoch dan barrier setelah provider merespons dan sebelum penerbitan flow/sesi. Uji concurrency untuk lookup yang menjadi stale akibat disable, email change, epoch change, recovery, timeout provider, dan respons terlambat. Penggantian Auth UUID harus diperlakukan sebagai perubahan identitas owner dengan persetujuan terpisah.

## Verifikasi lokal

Jalankan dari root repositori dengan toolchain yang sudah tersedia.

```powershell
& ./supabase/scripts/Get-MigrationPlan.ps1
& ./supabase/tests/Test-FoundationIntegration.ps1 -RunDisposable -WithOwnerLocator
& ./node_modules/.bin/tsc.cmd -p tsconfig.server.json
& ./node_modules/.bin/eslint.cmd api server tests/auth
npm run lint
npm run build
node --experimental-strip-types --disable-warning=ExperimentalWarning --experimental-test-isolation=none --test tests/auth/bff.test.ts tests/auth/browser-boundary.test.ts tests/auth/owner-identity.test.ts
```

Runner memakai PostgreSQL 17, cluster sementara dan koneksi loopback. Verifier historis tahap 1–4 berjalan sebelum tahap 5. Tahap 5 memakai nama DB unik selama apply dan tes locator, lalu memakai nama fixture historis untuk regresi kumulatif. Fixture publikasi, Storage, concurrency profil, dan integrasi menyediakan byte envelope sintetis yang hanya memenuhi bentuk struktural ketika kolom locator tersedia. Tes Node memakai kunci acak in-memory dan alamat `.invalid` untuk verifikasi kriptografi terpisah. Restore independen memeriksa cakupan runner yang sudah ada. Graf impor dan scan marker bundle menguji isolasi untuk kode aplikasi serta aset yang dipindai.

## Handoff dan gate hosted

05C.2 mengevaluasi `@supabase/supabase-js@2.95.0`, `pg@8.16.3` dan `@types/pg@8.15.5` bila dibutuhkan. Periksa versi yang didukung, Node 22, TypeScript 6, engine dan peer transitif, lisensi, advisori, integrity, lockfile, boundary bundle dan mismatch tipe Node v24. Kandidat belum merupakan persetujuan instalasi.

Hosted tetap HOLD. Diperlukan persetujuan migrasi dan kondisi awal owner, material key, TLS, role runtime, akun, recovery dan MFA, kontrol CSRF/limiter 05D, AAL2 05E, serta verifikasi integrasi Preview. Phase 05C.1 tidak menambah rute publik, adapter hosted, session cookie, atau workflow operator nyata.
