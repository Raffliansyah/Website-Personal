# Phase 05A — Threat model dan rencana verifikasi

Trust boundary berurutan dari browser, Vercel ingress dan BFF, Supabase Auth, PostgreSQL dan Storage, hingga konsol/operator. Akun operator, project keys, email, faktor TOTP, sesi opaque, ciphertext, proof dan status publikasi adalah aset utama. Kolom fondasi hanya mencatat dukungan yang sudah ada. Mitigasi runtime dan pengujiannya adalah pekerjaan fase mendatang.

| Ancaman dan permukaan | Fondasi | Mitigasi runtime dan uji wajib | Risiko sisa |
| --- | --- | --- | --- |
| Credential stuffing pada login | Owner tunggal, bucket | Bucket lintas sumber, MFA, fixture percobaan terdistribusi | Password provider yang dicuri |
| Brute force password/TOTP | Bucket, expiry flow | Batas per sumber/akun/flow, uji tepat di boundary dan concurrency | DoS terhadap owner |
| Enumerasi username | UUID dan username unik | Error/size seragam, uji distribusi latency dan flow invalid | Sinyal timing provider |
| Fixation melalui cookie atau flow | Digest unik | Rotasi sesudah assurance upgrade, uji cookie presesi dan replay | XSS aktif |
| Pencurian cookie | Expiry, revoked, epoch | Secure HttpOnly, idle, revoke, uji setelah logout dan reset | Endpoint owner yang sudah kompromi |
| CSRF pada POST | Guard SQL untuk mutation | Origin + token, uji cross-site, sibling origin, null Origin | Script dalam origin yang sah |
| XSS pada admin/konten | Proyeksi publik terpisah | CSP, escaping, uji HTML dan URL konten, no third-party di recovery | Dependency atau admin content compromise |
| Akses Auth langsung | Role no-login, AAL DB | Disable signup, provider limits, vendor session tidak membuka CMS, uji langsung hanya di dev berizin | Endpoint Auth tetap publik dan bisa diabuse |
| Eskalasi privilege | RLS, grant sempit | Pisahkan role, startup checks, uji grant dan user UUID mismatch | Secret role dicuri |
| IDOR target/flow | Binding proof dan receipt | Validasi target server, uji silang sessions, IDs dan locales | Salah klasifikasi resource baru |
| Replay mutation | Receipt dan proof consumed | Uji request identik, fingerprint berubah, window expired, timeout commit | Hasil ambigu setelah window |
| Proof step-up palsu | Proof bertipe, TTL | Challenge baru provider, uji AAL lama dan challenge/session salah | Faktor provider kompromi |
| Tiket palsu | SQL binding | HMAC dan parsing ketat, uji penukaran action, scope, kid, jam | Key signing dicuri |
| Race refresh | Lease/epoch tersedia | CAS dan lock, uji dua workers, timeout dan token late | Re-login akibat hasil ambigu |
| Race owner disable | Owner epoch dan lock | Lock order dan reset epoch, uji disable bersamaan commit/refresh | Mutasi yang selesai sebelum disable |
| Secret dalam Vite | Frontend sekarang terpisah | Import boundary dan scan output source map/static assets, uji marker sintetis | Secret yang ditulis manual |
| Kebocoran Preview → production | Project dev terpisah secara rencana | Exact env tuple, jar/cookie dan key berbeda, uji mismatch | Salah config operator |
| Role DB terlalu luas | NOLOGIN, role owners | Aktivasi terpisah, EXECUTE allowlist, tes privilege negatif | Definer bug pada fungsi baru |
| Callback sabotase atau redirect | Recovery flow tersedia | Exact URL, allowlist, one-time dan no-referrer, uji scanner dan redirect | Email kompromi |
| Supply-chain | Lockfile | Pin review, advisories, license dan CI reproducible, uji tree clean | Advisory belum diketahui |
| Log sensitif | Envelope dan digest schema | Structured allowlist, deny query/cookie/body, fixture marker pada observability test | Platform log di luar kontrol aplikasi |

## Frontend admin

Gunakan group route lazy untuk login, MFA/enrollment, recovery dan dashboard. Status awal pending mengambil sesi dari BFF. Guard UI mengarahkan anonymous ke login, flow ke layar sesuai state, dan AAL2 ke halaman yang diminta hanya jika path ada dalam allowlist internal. Jangan meletakkan data rahasia dalam state global, localStorage, URL atau cache. Saat logout hapus cache admin dan abaikan response dari request lama. UI hanya mengendalikan navigasi, sedangkan setiap endpoint tetap memeriksa sesi, assurance dan izin. Tangani jaringan lambat, error generik, expired flow, retry, dan happy path tanpa menampilkan provider details.

Pertahankan desain Midnight Electric Blue dan token/primitif saat ini. Login menampilkan username dengan autocomplete username, password dengan current-password dan tombol show/hide yang bisa difokuskan serta label aksesibel, dan tautan recovery. Tidak ada signup atau social login. MFA menerima input satu kali, dukung paste dan autocomplete one-time-code. Recovery password memakai new-password. State loading mencegah double submit dan mengumumkan status melalui live region. Label EN/ID, error terasosiasi, focus-visible dan perpindahan fokus, contrast, reduced motion, keyboard, mobile dan tema light/dark/system wajib diverifikasi. Enrollment menampilkan QR dan jalur manual dalam flow terbatas.

## Pengujian dan integrasi

1. Lokal tanpa kredensial menggunakan fake provider dengan clock kendali, fixture sintetis dan kegagalan deterministik. Uji schema/env, cookie, CSRF, canonicalization, cipher tampering dan key rotasi, ukuran/method, redaksi dan assurance gating. Uji response/UI lint, build, a11y, keyboard, route reload, logout pada tab paralel, dan inspeksi bundle.
2. Integrasi database sekali pakai dengan migration planner, apply lokal hanya setelah izin, uji role/grant/RLS, limiter atomik, CAS dengan beberapa koneksi, lock order, owner epoch, proof expiry dan exact receipt replay. Uji failure injection pada tiap batas provider/DB, terutama refresh dan password reset. Pertahankan test Phase 04. Simulasi lokal tidak membuktikan perilaku Supabase atau Vercel hosted.
3. Hosted dev hanya setelah persetujuan pemilik atas project/ref, schema approval, TLS, role, auth settings, mail, akun uji, akses Preview dan jadwal. Verifikasi AAL2 fresh dan re-challenge pada sesi AAL2, claim/session binding, refresh rotation dan timeout, recovery email/scanner/redirect, TLS CA, custom role/transaction pooler, limit sumber ingress serta deployment route. Verifikasi limit/Vercel region, scope rahasia, protections, static fallback dan host asli. Tidak memakai data production.
4. Production memerlukan sign-off terpisah untuk project, provisioning, migrasi, cutoff, observability dan rollback. Pertahankan URL, repo dan project Vercel. Pilih deploy terakhir yang sehat untuk rollback app, matikan Auth bila perlu, cabut sesi dan kredensial yang terdampak. Jangan rollback DDL destruktif secara otomatis. Verifikasi proyeksi publik dan kompatibilitas versi data sebelum cutover.

Sebelum push, tinjau author/committer di seluruh range outbound tanpa menerbitkan alamat kerja. Checkpoint terkini memakai noreply, commit sebelumnya perlu review pemilik. Jangan rewrite history tanpa persetujuan terpisah. Setujui versi dependensi, lalu verifikasi engine, lisensi, advisories resmi, header integrity dan lock diff, jalankan instalasi bersih berdasarkan lockfile setelah izin. Semua migration lama tetap byte-identik. Dengan `core.autocrlf=true`, rekomendasikan kebijakan LF eksplisit untuk migration masa depan lewat `.gitattributes`, hanya setelah uji fresh clone, raw Git blob dan working SHA-256, tanpa renormalisasi migration terdahulu.

## Urutan pelaksanaan

Semua path adalah kandidat. Setiap fase berakhir di checkpoint pemilik. No-hosted adalah default pada kolom yang tidak menyebut uji hosted berikutnya.

| Fase | Prasyarat, ruang lingkup dan berkas | DDL atau dependensi | Gate selesai dan keputusan pemilik |
| --- | --- | --- | --- |
| 05A | Checkpoint 04B, audit fondasi, dokumen `docs/auth/` | Tidak ada | Verifikasi hash, lint/build, keputusan arsitektur dan gate |
| 05B | Persetujuan eksplisit 05B, skeleton `api/`, `server/config/`, `tests/auth/`, isolated fixture dan route default-closed | Tanpa DDL. Tentukan pin secara lokal hanya jika diminta dan pasang setelah otorisasi dependensi | Uji precedence SPA/API, validasi env, marker anti-leak, method/size/no-store, lint/build. Tidak ada Auth hosted. Berhenti minta review. |
| 05C | 05B lulus. `server/auth/`, operator runbook, locator dan login di balik fixture sambil menunggu 05D | Migration additive locator/lookup bila disetujui. Kandidat Supabase JS/pg | Uji mapping, generic errors, lifecycle owner dan UUID mismatch. Persetujuan locator, operator dan tata cara enable. Hosted provision tetap gate terpisah. |
| 05D | 05B dan interface 05C. `server/security/`, fungsi DB sesi/limiter | Migration baru untuk fungsi/grant/lease bila diperlukan. Node native | Uji cookie, CSRF, rate/privacy, lease/expiry dan revoke. Login real masih HOLD hingga 05E dan gate hosted. |
| 05E | 05C–05D lulus. MFA, AAL2 dan recovery dalam `server/auth/` | Fungsi tambahan dan schema flow bila diperlukan setelah review. Kandidat SMTP dipilih owner | Uji simulator faktor/recovery. Hosted PoC hanya atas izin, termasuk SMTP dan TOTP. Owner menyetujui TTL serta lost-factor runbook. |
| 05F | 05E dan provider PoC lulus. `server/auth/step-up` dan binding CMS | Migration additive state challenge/proof writer, crypto native | Uji provider fresh challenge sudah AAL2, MAC, expiry, exact receipt dan rollback. Owner menyetujui signing rotation, CV tetap ditunda. |
| 05G | Kontrak API stabil. `src/features/admin/auth/` dan route lazy | Router hanya jika diperlukan dan disetujui | Uji bilingual, tema, a11y dan no secret di storage/bundle. Owner meninjau desain. |
| 05H | 05D–05G lulus. `tests/auth/`, evidence integrasi | Migration dev/runtime login hanya setelah otorisasi terpisah | Dev/Preview berizin, test seluruh gate, review privilege dan logs. Production HOLD. |
| 05I | 05H lulus. Hasil verifikasi dan checkpoint lokal | Tidak ada perubahan mendadak | Integrity, lint/build dan git privacy. Commit, push, merge, release masing-masing mengikuti batas persetujuan. |

Keputusan sebelum 05B. Pemilik mengonfirmasi scope fixture-only dan struktur BFF. Keputusan sebelum implementasi masing-masing meliputi locator dan DDL, calon TTL/rate, role/log retention, pilihan mail, recovery operator, target Preview, pin dependensi, key rotation dan hosted PoC. Ketidakmampuan provider membuktikan challenge baru, ketidakcocokan UUID, atau gagal membatasi runtime role adalah pemblokir aktivasi. Kembali ke review kontrak bila salah satunya gagal.
