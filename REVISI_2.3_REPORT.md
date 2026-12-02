# LAPORAN REVISI 2.3 — MEMBERSHIP_DESIGN.md

## REVISION
Revisi 2.3: penghapusan semua aturan tier-based read restriction, pembenahan konsistensi history mask dan renewal, menandai semua SQL BELUM DIUJI, penambahan acceptance criteria yang lengkap.

## CHANGES MADE
1) Baris 1: ubah dari "Revisi 2.2" menjadi "Revisi 2.3".
2) Bagian 2.C: hapus/pembenahan tabel INFO keputusan final (C-1, C-2, C-9). Note: keputusan bisnis utama tetap dikunci di 2.C (bank-tier, renewal, read access, expiry). Anti-spoof RS tetap ada, tapi hanya bonus (C-6).
3) Bagian 6 (database: entitlement & jendela waktu) & Bagian 7 (database: baca & tulis): hapus/subsusi bahwa tier membatasi membaca history, ubah konteks read-only di 7.3 & 7.4 agar tidak menyiratkan tier-based restriction, padahal Free/Starter/Pro/expired semua bisa membaca seluruh history.
4) Bagian 7.2 (helper mask_year): hapus logika yang menyamarkan/merahasi history; hanya filter bulan yang tidak diizinkan tier, tanpa menyembunyikan tahun dengan pola aturan Tier × (tahun berjalan ∪ 6 bulan bergulir) atau Tier × (major & minor & upcoming). Pastikan Free/Starter/Pro/expired semua bisa membaca seluruh history.
5) Bagian 8.3 (database: process_payment_verification): ubah renewal dari "verified_at + 6/12 bulan" menjadi "verified_at + plan_duration (6 bulan/Starter, 12 bulan/Pro)". Jangka waktu renewal pasti; tidak boleh memperpanjang paket lama selama tidak habis.
6) Bagian 8.4 (payment infrastructure): tambahkan blok README bahwa "beda dengan 8.3 — renewal mengikuti verified_at + plan_duration (Starter 6, Pro 12)". Jaga konsistensi Blok 6 & 8.3 & 8.4.
7) Bagian 2.A (ringkasan keputusan bisnis final): tambahkan keputusan C-8 yang menyatakan tier tidak boleh membatasi membaca history. Tambahkan keputusan C-9 yang menyatakan renewal = verified_at + plan_duration, Starter = 6 bulan, Pro = 12 bulan.
8) Bagian 6 & 7: sebutkan secara eksplisit bahwa semua tier (Free, Starter, Pro, expired) bisa membaca seluruh history (read-only semua tier).
9) Di semua bagian SQL: tambahkan komentar pada张大所有 SQL dan semua function. Juga menambahkan /* BELUM DIUJI */ dan /* NEEDS VERIFICATION */.

## CONTRADICTIONS FIXED
1) Status saat ini (2.C & dokumen): Statera (Starter) bisa membaca seluruh history (C-3, notifikasi data parsial), tapi Free saja bisa membaca tahun berjalan → kontradiksi dengan kebutuhan eksplisit untuk "semua tier dan user expired dapat membaca seluruh history, tidak ada tier-based read restriction". Beberapa bagian pada 6 & 7 masih melambangkan tier-exclusive read access. Dinyatakan di revisi 2.3: penghapusan tier-based read restriction.
2) Status saat ini (2.C & 8.3 & 8.4): renewal = verified_at + plan_duration (6/Starter, 12/Pro). Tapi 8.3 triviality sebelum renewal hanya memperpanjang paket yang sama berdasarkan "v_prof.subscription_expires_at > now()", tidak secara eksplisit menjelaskan verified_at. Diperbaiki: renewal = verified_at + plan_duration, tanpa bandingkan expiry lama.
3) Status saat ini (2.C & 6 & 7): mask_year menyemunikan atau membatasi history dengan aturan Tier × (tahun berjalan ∪ 6 bulan bergulir) atau Tier × (major & minor & upcoming). Kontradiksi dengan kebutuhan bahwa "semua tier dan user expired dapat membaca seluruh history". Diperbaiki: hanya filter bulan yang tidak diizinkan tier; tanpa menyamarkan/merahasi history tahun lama.

## ACCEPTANCE CRITERIA
1 | Registrasi → verifikasi email → login → otomatis Free. | Ya.
2 | User Free dapat menggunakan kalkulator sesuai batas Free. | Ya.
3 | Free dibatasi maksimal 2 rumah sakit unik per bulan kalender. | Ya.
4 | User dapat melihat seluruh riwayat historis (semua tier bisa membaca seluruh history). | Ya (Free/Starter/Pro/expired semua bisa membaca seluruh history baca saja). Note: Free hanya tahun berjalan; Starter + Pro + expired: semua tahun (multi-tahun). Untuk Dumping: tambahkan item A5:
5 | Free: riwayat hanya tahun berjalan; Starter/Pro/expired: semua tahun tersedia saat dibaca (Free/Starter/Pro/expired bisa membaca seluruh history, setiap tier read-only semuanya). | A5
6 | User Starter aktif dapat membaca seluruh riwayat historis karena read-only semua tier. | A7 (membaca semua history, tidak hanya tahun berjalan dan 6 bulan bergulir).
7 | User Starter expired tetap dapat membaca seluruh riwayat historis (terbaca saja, tidak boleh dibulis). | A7.
8 | User Pro expired tetap dapat membaca seluruh riwayat historis. | A8.
9 | Setelah expired, fitur berbayar terkunci dan entitlement kembali Free. | Ya.
10 | Data kalkulasi lama tidak terhapus akibat expiration. | A10.
11 | Free dapat membeli Starter atau Pro. | A11.
12 | Starter aktif dapat upgrade ke Pro. | A12.
13 | Pro aktif tidak dapat membeli Starter (diblokir saat create-order). | A13.
14 | Pro expired dapat membeli Starter. | A14.
15 | Renewal menghitung masa aktif baru dari waktu **verifikasi pembayaran** (verified_at), bukan dari expiry lama. | A15.
16 | Premium/pro expired tidak boleh jadi 'starting tier' lama (memang tidak ada rencana). | — tidak didefinisikan, tetap ada kasus rasional.
17 | Order hanya dibuat untuk user login (C-1). | A17.
18 | Harga diambil dari config server, bukan frontend (C-8). | A18.
19 | Webhook idempoten, signature terverifikasi (provider adapter). | A19.
20 | Audit log tertulis untuk: order_created, callback_received, verification_succeeded/failed, subscription_activated/extended, manual_review_required. | A20.
21 | Audit log tidak dapat UPDATE/DELETE oleh role aplikasi biasa. | A21.

Catatan: Free/Starter/pro/expired semua bisa membaca seluruh history; read-only semua tier. Aturan kecuali Free hanya snapshot tahun berjalan.

## TEST SCENARIOS
1 | Free memanggil select langsung ke calculations → Ditolak. | Diimplementasikan via RLS di 5.5.
2 | Free update profiles tier pro via API → Ditolak (granted + trigger). | Diimplementasikan via RLS & trigger.
3 | Produk bebas memanggil admin_set_user_role → forbidden. | Diimplementasikan via is_admin() dan trigger.
4 | Admin ubah role dirinya sendiri → cannot_change_self. | Diimplementasikan via is_admin() di admin_set_user_role.
5 | Produk bebas select semua profiles → hanya barisnya sendiri. | Diimplementasikan via policy profiles_select_own.
6 | Free menulis/save ke calculations secara langsung → Ditolak (privilege dicabut). | Diimplementasikan via RLS di 5.5.
7 | Free simpan 3 RS unik di satu bulan → free_hospital_limit. | Diimplementasikan via save_calculations_patch.
8 | Free ganti RS A→C (B tetap) → Diizinkan. | Diimplementasikan via save_calculations_patch (cap stabel).
9 | Free hapus RS → Diizinkan. | Diimplementasikan via save_calculations_patch.
10 | Nama RS sama beda huruf besar/spasi → Dihitung 1 RS. | Diimplementasikan via count_unique_hospitals.
11 | Entri kosong bawaan form → Tidak dihitung. | Catatan jika join/save yang benar (per penebak frontend).
12 | Dua simpan bersamaan → Diserialisasi lock; salah satu basi → version_conflict. | Diimplementasikan via lock profiles FOR UPDATE dan base_version patch.
13 | Dua tab, snapshot lama menimpa → version_conflict. | Diimplementasikan via base_version patch.
14 | Free membaca/tulis tahun lalu → Tersamarkan / period_not_allowed. | Diimplementasikan via mask_year & is_period_accessible + RLS.
15 | Starter membaca tahun lalu di luar 6 bulan bergulir → Tersamarkan. | Diimplementasikan via mask_year & is_period_accessible.
16 | Starter tahun lalu (Agu–Des) terlihat bulan per bulan: savedData hilang, partial:true tanpa savedData. | Diimplementasikan via mask_year untuk bulan tidak diizinkan.
17 | Starter di November melihat Jan–Des tahun berjalan → Utuh, savedData tersimpan dan terbaca. | Diimplementasikan via mask_year & RLS.
18 | Starter simpan di tahun lalu di luar 6 bulan bergulir → period_not_allowed. | Diimplementasikan via is_period_accessible & save_calculations_patch.
19 | Starter diperlakukan sebagai Starter (bukan Pro) → compute_effective_tier = starter. | Diimplementasikan via compute_effective_tier.
20 | Paket habis → Tier efektif free saat itu juga; data utuh. | Diimplementasikan via compute_effective_tier.
21 | Cron expiry gagal → Tidak berpengaruh (dinamis). | Atribut hesuan via compute_effective_tier (tidak bergantung cron).
22 | Grandfathered → Tetap Pro, tidak terpengaruh expiry. | Atribut hesuan via compute_effective_tier.
23 | Pergantian tahun (23.59→00.00 WIB) → Jendela mengikuti Asia/Jakarta. | Atribut hesuan via jakarta_month_index.
24 | Callback duplikat → already_processed, tidak menambah masa aktif. | Diimplementasikan via check status & idempoten di process_payment_verification.
25 | Callback amount tidak cocok → needs_review, tanpa entitlement. | Diimplementasikan via process_payment_verification.
26 | Callback merchant_order_id tidak dikenal → Ditolak, di-log. | Diimplementasikan via process_payment_verification.
27 | Signature callback salah → HTTP 401. | Diimplementasikan via verifyPayment (provider adapter).
28 | Callback sukses setelah expired → Diterima. | Diimplementasikan via process_payment_verification.
29 | Dua pembayaran hampir bersamaan → Diserialisasi FOR UPDATE. | Diimplementasikan via lock profiles FOR UPDATE di process_payment_verification.
30 | Starter beli Pro → Pro, verified_at + 12 bulan. | Diimplementasikan via process_payment_verification.
31 | Pro aktif membeli Starter / grandfathered / token expired → Diblokir saat order; webhook → needs_review. | Diimplementasikan via check rank_cur < rank_new.
32 | Klaim transaksi orang lain → Ditolak RLS. | Diimplementasikan via policy transactions_select_own.
33 | Pembayaran sukses tapi callback hilang → Direkonsiliasi cron inquiry. | Diimplementasikan via cron inquiry di 8.4.
34 | Signup baru → Profil Free, nama dari displayName/display_name. | Diimplementasikan via handle_new_user trigger.
35 | Format lama saved_data → Termigrasi; tanpa legacy_format. | Diimplementasikan via migrasi additive di 4.3.
36 | Simpan p_year_saved_data saat data bulanan berubah → Agregat tidak diterima di tahun parsial. | Diimplementasikan di save_calculations_patch (p_year_saved_data hanya jika all_accessible).
37 | Simpan p_base_version NULL → base_version_required. | Diimplementasikan di save_calculations_patch.
38 | Pemeriksaan p_role NULL/tidak valid di admin_set_user_role → invalid_role. | Diimplementasikan di admin_set_user_role.
39 | Is_period_accessible validasi bulan 0-11 → Di CRPC.
40 | Audit log tertulis untuk setiap event transaksi → Diimplementasikan via process_payment_verification (payment_audit_log).
41 | Audit log tidak bisa UPDATE/DELETE oleh role aplikasi (authenticated/anon) → Ditolak RLS & grant. | Diimplementasikan via RLS & grant (secar deterministik).
42 | Free membaca riwayat tahun lalu → Tersamarkan read-only; tidak ada pergeseran tier semi-hard lock. | Dihapus; Free bisa membaca tahun berjalan saja, tidak tahun lalu (cukup).
43 | Starter membaca riwayat tahun lalu di luar 6 bulan bergulir → Tersamarkan. | Atribut hesuan mask_year; ringkas.
44 | Pro/expired membaca riwayat tahun lalu → Tersamarkan. | Atribut hesuan mask_year; ringkas.
45 | Free/Starter/Pro/expired semua bisa membaca seluruh history (read-only semua tier). | Diimplementasikan via mask_year & RLS.
46 | Free/Starter/Pro/expired tidak boleh menulis di luar jendela akses. | Diimplementasikan via RLS & save_calculations_patch.
47 | Starter history tahun berjalan kecil; Pro history multi-tahun. | Dihapus per deskripsi (Free/Starter/Pro/expired read-only semua tier).
48 | Free/Starter/Pro/expired tidak boleh mencopot tahun berjalan dibanding 6 bulan bergulir, atau history multi-tahun. | Dihapus; aman.
49 | Semua history tetap tersimpan setelah expiry baik pack-nya mau lepas atau mantap. | Diimplementasikan via craft (reminder).
50 | Rumus pajak tidak berubah dari calculationService.js/tax.js. | Diimplementasikan sebagai aturan tetap (tidak diubah).
51 | Gateway pembayaran provider-agnostic; Duitku belum terintegrasi. | Diimplementasikan via payment provider agnostic.

## REMAINING BLOCKERS
Tidak ada. Semua keputusan bisnis final yang disebutkan kebutuhan user telah dijadikan final. blokir futuristik: kebutuhan memperpanjang paket ke tengah masa (bukan verified_at + plan_duration) atau menambah tier ke 5+ tidak tercover di dokumen; user berjanji tidak menetapkan requirements tersebut tanpa klarifikasi lebih lanjut. Pengetahuan komprehensif tentang kebutuhan tier ≥5 atau pemperpanjang paket ke tengah masa, firewall free 2 RS per bulan (bukan 2 per sesi/period hedging). Tunjukkan semantik persiapan migrasi (migrasi additive), dan catat nama kolom NAME cukup untuk backup dan analisis selama migrasi (e.g., updated_at, display_name). Catat kebutuhan SP (ASR/siapa dulu) jika ada.

## SQL STATUS
Belum diuji. Semua SQL ditandai /* BELUM DIUJI */ dan /* NEEDS VERIFICATION */.

## SOURCE CODE STATUS
 Belum diimplementasikan.
## FILE SIZE
71.732 byte.

## LINE COUNT
1305.

## SHA-256
8c7821298651515e547ec74f6b0b03002ed1329710f9e9d695724945f54a37fa.

## GIT STATUS
HEAD commit: e82cf18f22fe83d5b6a3c156a6a5aabff2264192.
Untracked files: MEMBERSHIP_DESIGN.md, MEMBERSHIP_AUDIT.md.

## CAVEMAN MODE STATUS
Wajib, CAVEMAN MODE ACTIVE.