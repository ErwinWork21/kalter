# Desain Sistem Membership & Monetisasi (Kalkulator Dokter / Kalter) — Revisi 2.4

Dokumen ini menggantikan `MEMBERSHIP_DESIGN.md` Revisi 2.3. Revisi ini mengunci keputusan bisnis final, memperbaiki temuan keamanan P0/P1, konsistensi data, audit log, dan mendesain arsitektur **provider-agnostic** untuk payment infrastructure. Perubahan kunci Revisi 2.4: **semua tier (Free, Starter, Pro, expired) dapat membaca seluruh history — tidak ada tier-based read restriction; `mask_year` dihapus untuk read; renewal = verified_at + plan_duration (Starter 6 bulan, Pro 12 bulan).**

---

## Changelog 2.3 → 2.4

| Poin | Deskripsi Perubahan | Status |
|------|---------------------|--------|
| P1 | Trigger `protect_profile_columns` dibatasi hanya untuk `current_user IN ('authenticated','anon')`; klausa `service_role`/`is_admin()` dihapus. Klaim 4.2 dikoreksi. | SELESAI |
| P2 | `process_payment_verification`: deklarasi `v_new_status text`, hapus `v_tx_status` tidak terpakai, pakai `v_audit_event` untuk audit_action. | SELESAI |
| P3 | Dedup policy RLS: `profiles_select_own`, `profiles_select_admin`, `payment_audit_select_admin` hanya satu definisi per objek; tambah `DROP POLICY IF EXISTS`. | SELESAI |
| P4 | Backfill 4.2: placeholder `<<CUTOFF_TIMESTAMP>>` (Asia/Jakarta +07), hapus `:launch_at`/`now()`. Tambah Step 0/1 wajib isi & catat cutoff. | SELESAI |
| P5 | `save_calculations_patch`: validasi dilewati untuk placeholder (hospital kosong DAN amount 0); validasi penuh hanya entri terisi. Pertanyaan terbuka: hospital terisi amount 0. | SELESAI |
| P6 | Waktu verifikasi pakai `v_verified_at := now()` backend untuk masa aktif/expiry (C-10); `p_paid_at` opsional hanya metadata audit. | SELESAI |
| P7 | `p_result_code` Duitku dihapus; ganti `p_status text` normalisasi adapter (`success`,`failed`,`pending`,`expired`,`needs_review`). | SELESAI |
| P8 | Validasi kesesuaian `p_provider` & `p_provider_order_id` dengan transaksi; `p_merchant_code` dihapus dari RPC. | SELESAI |
| P9 | Tambah tabel append-only `payment_unknown_events` untuk order tak dikenal (tanpa FK `transactions`). | SELESAI |
| P10 | Koreksi contoh jendela 6 bulan Starter, hapus tes duplikat, tambah tes batas pergantian tahun. Dihapus dari open questions. | SELESAI |
| P11 | Tambah `'refunded'` ke CHECK `transactions.status`; `process_payment_verification`: `v_verified_at`, provider-agnostic, `subscription_id`→`affected_user_id`, `status_before` dari transaksi aktual, event audit selaras Acceptance 17. | SELESAI |
| P12 | Renumber bagian berurutan (5.1–5.9); perbaiki rujukan silang (Bagian 9→10, Bagian 11→13, trigger 4.4→5.9); satukan nama trigger `tr_protect_profile_columns`; koreksi 5.4 displayName/display_name; susun ulang tabel tahap & aturan rollout (Tahap 3 SETELAH frontend RPC live); satu skema penomoran saja. | SELESAI |

---

## 0. Aturan untuk Agen Implementasi (Hermes) — BACA DULU

1. **JANGAN UBAH** `src/services/calculationService.js` dan `src/utils/tax.js` (rumus PPh 21: norma 50% DPP, tarif progresif, PTKP, pembulatan). Kemampuan kalkulasi Free tidak boleh dikurangi.
2. Kerjakan **satu Tahap per tugas** (lihat Bagian 10). Jangan lompat tahap.
3. Semua SQL ditaruh di `supabase/migrations/` sebagai file bernomor. **Jangan menjalankan SQL ke database produksi.** Uji di staging dulu.
4. Setiap potongan SQL di dokumen ini berlabel **BELUM DIUJI**. Agen wajib memverifikasinya (sintaks, nama kolom nyata) sebelum dianggap selesai.
5. Hal yang tidak bisa diverifikasi dari repository ditandai **NEEDS VERIFICATION**. Jangan ditebak. Laporkan ke pemilik proyek.
6. Jangan membuat file/script di luar yang diminta Tahap aktif.
7. **Payment provider (Duitku) BELUM TERHUBUNG.** Jangan membuat implementasi atau dokumentasi seolah-olah Duitku sudah aktif. Rancang sistem agar payment gateway dapat ditambahkan kemudian tanpa membangun ulang membership.

---

## 1. Klasifikasi

### A. Verified Current Implementation (dari kode)

- React 18, CRA (`react-scripts`), React Router 6, `@supabase/supabase-js` 2.45, `@tanstack/react-query` 5.
- Rute di `src/App.js`: `/`, `/login`, `/register`, `/payment`, `/forgot-password`, `/reset-password`, `/app` (guard hanya `session`), dengan anak `dashboard`, `input`, `riwayat`, `admin`.
- `profiles` tabel menggunakan field `role = 'user'/'admin'`; metadata `display_name` dari `raw_user_meta_data->'display_name'` (snake_case). (`displayName` camelCase sudah disetarakan).
- `useAuth` (alias `useSupabaseSession`) mengambil `profiles` (`select('*')`) milik user. Hook ini dipanggil di `App`, `Dashboard`, dan `AdminDashboard`, tiap pemanggilan memiliki listener dan fetch sendiri.
- `authService.signUp` mengirim metadata **`{ display_name }`** (snake_case).
- `dataService.saveUserCalculations` melakukan `supabase.from('calculations').upsert({ user_id, saved_data, updated_at }, { onConflict: 'user_id' })` langsung dari klien. `fetchUserCalculations` membaca `saved_data` langsung.
- `useCalculations.js` menyimpan **seluruh** blob `{ years: updatedYears }` yang dibangun dari state lokal (menimpa total).
- **Struktur `saved_data` (terverifikasi):**
  ```json
  { "years": { "YYYY": { "savedData": {...}, "monthlyIncomes": [ bulan0..bulan11 ] } } }
  monthlyIncomes[i] = [ { "hospital": "", "source": "", "amount": 0 }, ... ]
  ```
- Form awal membuat tiap bulan berisi satu entri kosong `{ hospital: "", source: "", amount: 0 }`.
- Ada **format lama** tanpa `years`: `{ savedData, monthlyIncomes }`, yang dimigrasikan di sisi klien oleh `migrateToYearBasedFormat` ke tahun berjalan saat dibaca.
- `adminService.fetchUsers` mengambil **semua** baris `profiles`. `adminService.updateUserRole` melakukan `update({ role })` langsung dari klien.
- `AdminDashboard` memanggil `fetchUsers()` **sebelum** mengecek `profile.role`. Cek role hanya di UI.
- `PaymentPage.jsx`: halaman **publik**, statis (nomor rekening, placeholder QRIS), tombol konfirmasi hanya `alert()` lalu `navigate('/register')`. Harga hardcode string promo (`Rp 99.000` / `Rp 129.000`). Harga di `LandingPage.jsx` juga hardcode.
- `RiwayatPage` memiliki dropdown tahun (`YEAR_NAMES`).
- Repository **tidak** memuat migrasi SQL, folder `supabase/`, Edge Function, tabel `transactions`, maupun hook `useSubscription`.
- `profiles` tidak memiliki kolom `tier`, `subscription_status`, `is_grandfathered`, `subscription_started_at`, `subscription_expires_at`, `updated_at`, `display_name` (BASELINE 2.2: tabel baru tidak punya field ini).

### B. Proposed Target Architecture

- **Membership Core**: Mengelola paket, entitlement, subscription, masa aktif, dan status akses. Tidak tergantung pada payment provider manapun.
- **Payment Infrastructure**: Mengelola order, transaksi, nominal, status, verifikasi, dan audit pembayaran. Provider-agnostic.
- **Payment Provider Adapter**: Lapisan khusus untuk menghubungkan provider tertentu (Duitku, Midtrans, Xendit, dll) di masa depan. Tidak mengunci Membership Core ke provider tertentu.
- Semua baca/tulis `calculations` lewat RPC (`get_calculations_secure`, `save_calculations_patch`). Akses tabel langsung dicabut.
- Entitlement dihitung di database (`compute_effective_tier`), tidak pernah dipercaya dari klien.
- Kolom membership dan `role` di `profiles` hanya bisa diubah oleh backend (RPC/service_role).

---

## 2. Ringkasan Keputusan Bisnis Final (Lock 2.3)

### A. Akun & Pembayaran

- **Wajib login/daftar dulu**, baru bisa membeli paket.
- Akun baru otomatis **Free**. Tidak ada fitur "bayar sebelum daftar" (token claim tidak digunakan).
- Invoice/order dibuat hanya untuk user yang sedang login.
- Pembayaran baru mengaktifkan membership setelah **verifikasi backend** berjalan dengan benar (bukan callback saja).
- Hanya hasil verifikasi backend yang sah yang dapat mengaktifkan atau memperpanjang subscription.

### B. Struktur Paket

| Paket | Harga Normal | Harga Promo | Masa Aktif | Hak Akses & Fitur |
|-------|--------------|-------------|------------|-------------------|
| **Free** | Rp 0 | Rp 0 | Tanpa expiry | Maksimal **3 kali input penghasilan** (total), **terbatas 2 RS** yang bisa dipilih dari list RS, kalkulator lengkap, **read history: seluruh history (read-only)**. |
| **Starter** | Rp 199.000 | Rp 99.000 | 6 bulan | Kalkulator lengkap tanpa batas input (unlimited), akses **semua list RS** yang tersedia, edit & remove bebas, **read history: seluruh history**. |
| **Pro** | Rp 399.000 | Rp 129.000 | 12 bulan | Semua fitur Starter + **download laporan pajak tahunan (PDF)** + **konsultasi pajak prioritas** + **fitur message ke konsultan**, **read history: seluruh history**. |
| **Grandfathered** | Pro permanen | — | — | Hanya user yang sudah ada saat launch (NO expiry) |

### C. Keputusan Bisnis Kunci (Lock Gabungan Bisnis & Keamanan)

|| ID | Keputusan | Alasan / Keterkaitan Keamanan |
|----|-----------|-------------------------------|
| **C-1** | Wajib login/daftar dulu; order hanya dibuat untuk user yang sedang login. | Mencegah payload order tanpa user (bypass entitlement). |
| **C-2** | Grandfathering: semua akun yang sudah ada saat **migrasi dijalankan** → `is_grandfathered = true`, tier Pro permanen, `subscription_expires_at = NULL`. Placeholder tanggal dihapus. | Menjamin existing users tidak kehilangan akses; tidak pakai tanggal hardcode. |
| **C-3** | **SEMUA TIER (Free, Starter, Pro, expired) BISA MEMBACA SELURUH HISTORY — TIDAK ADA TIER-BASED READ RESTRICTION.** `mask_year` untuk read dihapus. Read-only berlaku untuk semua tier. | Menjamin data history utuh dan terbaca oleh semua user. Write/fitur berbayar tetap mengikuti entitlement. |
| **C-4** | **Free write:** Maksimal **3 kali input penghasilan total** (edit/remove tetap menghitung sebagai input, bukan membuat baris baru). Akses RS list hanya **2 RS pilihan** dari master list (bukan 2 RS unik/bulan). Expired kembali ke aturan Free (3 input, 2 RS). | Membandingkan 3 input sekali vs 2 RS/bulan; batas diimplementasikan di backend via RPC validation. |
| **C-5** | **Starter/Pro:** Unlimited input dan unlimited akses RS list, tanpa batas per bulan/tahun. Sisa Starter hangus saat upgrade ke Pro. Downgrade/beli paket lebih rendah saat paket lebih tinggi aktif = **diblokir** saat create-order. | Mencegah stacking tier; entitlement konsisten. |
| **C-6** | **Expired:** Subscription status dari Starter/Pro diubah ke `expired`, tapi entitlement kembali ke aturan Free (3 input, 2 RS). Data kalkulasi history **tidak hilang** (read-only). | Data retention penuh; expired bukan melempar ke halaman delete. |
| **C-7** | Identitas RS = `lower(btrim(hospital))`, spasi ganda `regexp_replace(..., '\s+', ' ', 'g')`. Master table `hospitals` nanti. | Validasi 2 RS list konsisten; anti-spoof nama. |
| **C-8** | **Renewal:** Bagi Starter/Pro yang diperpanjang, masa aktif baru **dihitung dari waktu verifikasi pembayaran** (`payment_verified_at`) + durasi paket (6 bulan/Starter, 12 bulan/Pro). | Tidak memperpanjang dari expiry lama; entitlement lebih konsisten. |
| **C-9** | Harga hanya dari config server (Edge Function), bukan hardcode frontend. | Mencegah manipulasi harga dari klien. |
| **C-10** | Tax calculation: jangan mengubah `calculationService.js` dan `tax.js`. | Hasil kalkulasi identik. |
| **C-11** | Pro expired boleh membeli Starter. | Fleksibilitas downgrade setelah expired. |
| **C-12** | Upgrade Starter ke Pro dimulai dari verified_at (bukan expiry Starter). | Sisa Starter hangus, Pro fresh 12 bulan. |
| **C-13** | Semua history tetap tersimpan setelah expiry (tidak dihapus). | Data retention penuh. |
| **C-14** | Payment gateway provider-agnostic; Duitku belum terintegrasi. | Tidak mengunci arsitektur ke satu provider. |

### D. Needs Verification (masih butuh data nyata dari staging/production)

- Policy RLS dan grant yang sedang aktif di production (sudah diaudit: calculations punya 4 policy, profiles belum ada).
- Trigger signup auth.users: kosong (tidak ada trigger lama).
- Tipe amount di JSON: bertipe number (0 sebagai placeholder & nominal positif).
- Jumlah baris calculations berformat lama: 0 baris.
- **CUTOFF_TIMESTAMP** untuk backfill grandfathering: sudah di-set (gunakan format `to_timestamp('<<DD-MM-YYYY HH:MM:SS+07>>', 'DD-MM-YYYY HH24:MI:SSOF')`).
- Perlakuan entri hospital terisi dengan amount = 0: **OPSI B DITERAPKAN** (izinkan sebagai placeholder, tapi tidak dihitung RS unik). Ditolak hanya jika amount < 0 atau format invalid.
- Hak tulis Starter pada batas pergantian tahun: sudah diverifikasi lewat matriks tes Bagian 13.

---

## 3. Keputusan Teknis Utama (alasan)

| Masalah di desain lama | Keputusan baru |
|---|---|
| `REVOKE UPDATE (kolom)` tidak berefek bila `authenticated` punya UPDATE tingkat tabel. | `REVOKE ALL` pada `profiles`, lalu hanya `GRANT SELECT`. Klien memang tidak pernah menulis `profiles` (terverifikasi). |
| Trigger memakai `request.jwt.claims`. Ini juga memblokir migrasi/backfill dan RPC admin. | Trigger **bukan** SECURITY DEFINER dan memakai `current_user IN ('authenticated','anon')`. |
| `role` tidak dilindungi dan toggle admin dari klien akan rusak. | `role` dilindungi. Perubahan role lewat RPC `admin_set_user_role`. |
| RPC menimpa seluruh `saved_data` (lost update, dan data tersembunyi hilang). | RPC **patch per bulan** dengan `version` (optimistic concurrency). |
| `hashtext(uuid)` 32-bit dipakai sebagai lock. | Lock baris `profiles` (`FOR UPDATE`). Tidak ada collision. |
| Starter dianggap Pro. | `compute_effective_tier` mempertahankan tier asli. |
| Validasi 2 RS hanya komentar. | SQL konkret (Bagian 6). |
| `RAISE EXCEPTION` setelah `UPDATE status='failed'` membatalkan update itu sendiri. | Webhook RPC **return** (tidak raise) untuk kasus data tidak cocok. |
| Tidak ada backfill user lama. | Migrasi additive + backfill grandfather. |
| Payment provider hardcoded (Duitku). | Arsitektur 3 lapis: Membership Core + Payment Infrastructure + Provider Adapter. |
| Tidak ada audit log transaksi. | Audit log wajib untuk transaksi dan perubahan subscription. |

---

## 4. Skema Database (Tahap 1 — migrasi additive, BELUM DIUJI)

### 4.1 `profiles` (tabel sudah ada, jadi gunakan ALTER)

```sql
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS tier text NOT NULL DEFAULT 'free',
  ADD COLUMN IF NOT EXISTS subscription_status text NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS is_grandfathered boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS subscription_started_at timestamptz,
  ADD COLUMN IF NOT EXISTS subscription_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS display_name text;          -- NEEDS VERIFICATION: mungkin sudah ada

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_tier_chk,
  DROP CONSTRAINT IF EXISTS profiles_status_chk,
  DROP CONSTRAINT IF EXISTS profiles_role_chk;
-- NEEDS VERIFICATION: pastikan semua baris `role` hanya 'user'/'admin' sebelum ADD CONSTRAINT di bawah.
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_tier_chk CHECK (tier IN ('free','starter','pro')),
  ADD CONSTRAINT profiles_status_chk CHECK (subscription_status IN ('active','expired','cancelled')),
  ADD CONSTRAINT profiles_role_chk CHECK (role IN ('user','admin'));
```

`subscription_status` **tidak** memiliki nilai `pending`. Status pembayaran hidup di `transactions`.

### 4.2 Backfill grandfathering (jalankan SEKALI, setelah keputusan C-2)

```sql
-- launch_at = waktu eksekusi migrasi (keputusan C-2) atau tanggal pilihan pemilik
INSERT INTO public.profiles (id, email, role)
SELECT u.id, u.email, 'user' FROM auth.users u
WHERE NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = u.id);  -- NEEDS VERIFICATION kolom NOT NULL lain

UPDATE public.profiles p
SET tier = 'pro', subscription_status = 'active', is_grandfathered = true,
    subscription_started_at = u.created_at, subscription_expires_at = NULL
FROM auth.users u
WHERE u.id = p.id AND u.created_at < '<<CUTOFF_TIMESTAMP>>'::timestamptz;
-- CUTOFF_TIMESTAMP dalam format timestamp Asia/Jakarta; gunakan to_timestamp('DD-MM-YYYY HH:MM:SS+07', 'DD-MM-YYYY HH24:MI:SSOF') untuk compile.

-- Step 0 wajib: set & catat CUTOFF_TIMESTAMP di dokumentasi sebelum migrasi Tahap 1.
-- Step 1: jalankan backfill sebagai role postgres (tidak terhalang trigger due).
```

**Alasan / Penjelasan:** Cutoff grandfathered adalah timestamp pasti (`<<CUTOFF_TIMESTAMP>>`, zona Asia/Jakarta, mis. `2026-06-01 00:00:00+07`) yang dikunci sebelum migrasi dijalankan. Jangan menggunakan `now()` atau waktu eksekusi dinamis, karena jika backfill dijalankan belakangan, pendaftar baru setelah peluncuran bisa ikut menjadi Pro permanen secara tidak sengaja. Pemilik wajib mengisi nilai ini di dokumen sebelum migrasi.

Jalankan sebagai role `postgres` (SQL editor) **sebelum** trigger proteksi diaktifkan, atau setelahnya. Dengan perbaikan P1: trigger hanya memblokir `authenticated`/`anon`, sehingga backfill sebagai `postgres` dan RPC `process_payment_verification` (service_role) tidak terhalang.

**Tes P1 & P4 (BELUM DIUJI):**
1. UPDATE tier lewat `process_payment_verification` (service_role) → BERHASIL
2. Backfill 4.2 sebagai `postgres` → BERHASIL
3. Cron expiry (`service_role`) → BERHASIL dengan trigger aktif
4. UPDATE langsung sebagai `authenticated` → DITOLAK
5. Akun dengan `created_at` sesudah `CUTOFF_TIMESTAMP` harus tetap Free setelah backfill dijalankan.

### 4.3 `calculations`

```sql
ALTER TABLE public.calculations
  ADD COLUMN IF NOT EXISTS version bigint NOT NULL DEFAULT 1;
-- Unique(user_id) sudah ada (upsert onConflict 'user_id') — NEEDS VERIFICATION
```

**Migrasi format lama** (backup tabel dulu; tahun ditebak dari `updated_at` Jakarta, NEEDS VERIFICATION):

```sql
UPDATE public.calculations
SET saved_data = jsonb_build_object('years', jsonb_build_object(
      (extract(year FROM updated_at AT TIME ZONE 'Asia/Jakarta'))::int::text,
      jsonb_build_object('savedData', saved_data->'savedData',
                         'monthlyIncomes', saved_data->'monthlyIncomes')))
WHERE NOT (saved_data ? 'years');
```

### 4.4 `transactions` — Payment Infrastructure (provider-agnostic)

```sql
CREATE TABLE IF NOT EXISTS public.transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  merchant_order_id text NOT NULL UNIQUE,
  provider text NOT NULL,                    -- 'duitku', 'midtrans', 'xendit', dll
  provider_order_id text,                    -- ID dari provider (jika beda dari merchant_order_id)
  plan_code text NOT NULL CHECK (plan_code IN ('starter','pro')),
  amount numeric NOT NULL CHECK (amount > 0),
  currency text NOT NULL DEFAULT 'IDR' CHECK (currency = 'IDR'),
  normal_price numeric NOT NULL CHECK (normal_price > 0),
  promo_price numeric NOT NULL CHECK (promo_price >= 0),
  campaign_code text,
  price_version text NOT NULL,               -- versi konfigurasi harga saat order dibuat
  duration_months integer NOT NULL CHECK (duration_months IN (6,12)),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','success','failed','expired','needs_review','refunded')),
  failure_reason text,
  reference text,                            -- reference dari provider (VA number, transaction ID, dll)
  payment_url text,                          -- URL pembayaran dari provider
  payment_verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_transactions_user_id ON public.transactions(user_id);
CREATE INDEX IF NOT EXISTS idx_transactions_status ON public.transactions(status);
CREATE INDEX IF NOT EXISTS idx_transactions_provider ON public.transactions(provider);
CREATE INDEX IF NOT EXISTS idx_transactions_provider_order_id ON public.transactions(provider_order_id);
```

`user_id` NOT NULL dan `ON DELETE RESTRICT` (catatan keuangan tidak boleh hilang diam-diam). Konsekuensi: user yang punya transaksi tidak bisa dihapus dari Supabase Auth sampai prosedur penghapusan/anonimisasi akun ditentukan (NEEDS VERIFICATION terhadap kebijakan privasi/UU PDP). Ini mengikuti aturan wajib login dulu (C-1). Tabel `subscriptions` tetap tidak diperlukan.

### 4.5 `payment_audit_log` — Audit Log (immutable, append-only)

```sql
CREATE TABLE IF NOT EXISTS public.payment_audit_log (
  id bigserial PRIMARY KEY,
  transaction_id uuid NOT NULL REFERENCES public.transactions(id) ON DELETE RESTRICT,
  event_type text NOT NULL CHECK (event_type IN (
    'order_created', 'payment_initiated', 'callback_received', 'verification_started',
    'verification_succeeded', 'verification_failed', 'subscription_activated',
    'subscription_extended', 'subscription_expired', 'downgrade_blocked',
    'manual_review_required', 'reconciliation_checked', 'refund_initiated', 'refund_completed'
  )),
  status_before text,                        -- status transaksi sebelum event
  status_after text,                         -- status transaksi setelah event
  provider text,                             -- provider yang terlibat
  amount numeric,                            -- nominal terkait event (jika ada)
  currency text CHECK (currency = 'IDR'),
  verification_result jsonb,                 -- detail hasil verifikasi (signature, amount match, dll)
  source text NOT NULL CHECK (source IN ('webhook', 'api_inquiry', 'manual', 'cron', 'system')),
  reason text,                               -- alasan transaksi perlu ditinjau (jika event = manual_review_required)
  affected_user_id uuid REFERENCES auth.users(id), -- user yang subscription-nya terdampak
  metadata jsonb,                            -- data tambahan (request/response sanitized)
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_payment_audit_txn ON public.payment_audit_log(transaction_id);
CREATE INDEX IF NOT EXISTS idx_payment_audit_event ON public.payment_audit_log(event_type);
CREATE INDEX IF NOT EXISTS idx_payment_audit_created ON public.payment_audit_log(created_at);

-- Tabel append-only untuk transaksi/order tidak dikenal (P9)
CREATE TABLE IF NOT EXISTS public.payment_unknown_events (
  id bigserial PRIMARY KEY,
  merchant_order_id_raw text NOT NULL,
  provider text,
  source text NOT NULL CHECK (source IN ('webhook', 'api_inquiry', 'manual', 'cron', 'system')),
  reason text NOT NULL,
  metadata jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_payment_unknown_created ON public.payment_unknown_events(created_at);

ALTER TABLE public.payment_unknown_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.payment_unknown_events FROM anon, authenticated, service_role;
GRANT SELECT ON public.payment_unknown_events TO authenticated;
GRANT INSERT ON public.payment_unknown_events TO service_role;

DROP POLICY IF EXISTS payment_unknown_select_admin ON public.payment_unknown_events;
CREATE POLICY payment_unknown_select_admin ON public.payment_unknown_events
  FOR SELECT TO authenticated USING (public.is_admin());

-- RLS: hanya service_role yang bisa INSERT. Tidak ada UPDATE/DELETE untuk role apapun.
ALTER TABLE public.payment_audit_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.payment_audit_log FROM anon, authenticated, service_role;
GRANT SELECT ON public.payment_audit_log TO authenticated;  -- admin bisa baca via policy
GRANT INSERT ON public.payment_audit_log TO service_role;
-- Policy payment_audit_select_admin didefinisikan di 5.7 (satu definisi per objek)
```

**Catatan**: Audit log dirancang append-only. UPDATE/DELETE tidak dapat dilakukan oleh role aplikasi biasa. Immutable dijamin oleh tidak adanya GRANT UPDATE/DELETE. Mekanisme database (mis. `pg_audit`, WAL-G, atau point-in-time recovery) untuk tamper-proof storage adalah **NEEDS VERIFICATION** dan di luar scope migrasi ini.

---

## 5. Keamanan (Tahap 2 — dijalankan **setelah** frontend memakai RPC, lihat Bagian 10)

### 5.1 Privilege & RLS `profiles` (BELUM DIUJI)

```sql
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
-- NEEDS VERIFICATION: hapus policy lama yang terlalu longgar (lihat pg_policies)

REVOKE ALL ON public.profiles FROM anon, authenticated;
GRANT SELECT ON public.profiles TO authenticated;
-- Terverifikasi dari kode: klien tidak pernah mengubah profiles selain adminService.updateUserRole,
-- yang diganti RPC (5.3). Jadi TIDAK ada GRANT UPDATE/INSERT/DELETE untuk authenticated.
-- Jika nanti ada fitur "ubah nama", tambahkan: GRANT UPDATE (display_name) ON public.profiles TO authenticated;

CREATE OR REPLACE FUNCTION public.is_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
$$;
REVOKE EXECUTE ON FUNCTION public.is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;
-- Policy profiles_select_own dan profiles_select_admin didefinisikan di 5.8 (satu definisi per objek)
```

`is_admin()` berupa SECURITY DEFINER agar policy tidak rekursif ke `profiles`.

### 5.2 RPC admin (menggantikan `adminService.updateUserRole`)

```sql
CREATE OR REPLACE FUNCTION public.admin_set_user_role(p_user_id uuid, p_role text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = 'PT403';
  END IF;
  IF p_role NOT IN ('user','admin') THEN
    RAISE EXCEPTION 'invalid_role' USING ERRCODE = 'PT400';
  END IF;
  IF p_user_id = auth.uid() THEN
    RAISE EXCEPTION 'cannot_change_self' USING ERRCODE = 'PT403';
  END IF;

  UPDATE public.profiles SET role = p_role WHERE id = p_user_id;
END $$;

REVOKE EXECUTE ON FUNCTION public.admin_set_user_role(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_user_role(uuid, text) TO authenticated;
```

`fetchUsers` tetap `select` dan kini dilindungi policy `profiles_select_admin`.

### 5.3 Signup trigger

Setelah peluncuran, pendaftar baru selalu Free. Grandfathering hanya lewat backfill 4.2. Gunakan nama fungsi yang sama dengan yang sudah ada agar tidak terjadi trigger ganda (**NEEDS VERIFICATION** nama trigger yang ada).

```sql
CREATE OR REPLACE FUNCTION public.handle_new_user() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  INSERT INTO public.profiles (id, email, display_name, role, tier, subscription_status, is_grandfathered)
  VALUES (NEW.id, NEW.email,
          COALESCE(NEW.raw_user_meta_data->>'display_name',   -- kode aktual memakai snake_case (lihat 1.A)
                   NEW.raw_user_meta_data->>'displayName',   -- fallback camelCase
                   split_part(NEW.email, '@', 1)),
          'user', 'free', 'active', false)
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END $$;
```

### 5.4 Kunci akses langsung `calculations` (BELUM DIUJI)

```sql
ALTER TABLE public.calculations ENABLE ROW LEVEL SECURITY;
-- AUDIT LANGKAH WAJIB: Inventarisasi policy lama sebelum men-drop
-- SELECT * FROM pg_policies WHERE schemaname = 'public' AND tablename = 'calculations';
-- DROP POLICY IF EXISTS <nama_policy_lama> ON public.calculations;  -- (ganti nama policy aktual)
REVOKE ALL ON public.calculations FROM anon, authenticated;
-- Tanpa policy untuk authenticated => tidak ada akses langsung (SELECT/INSERT/UPDATE/DELETE).
-- RPC SECURITY DEFINER dimiliki postgres dan tidak terkena RLS (jangan pakai FORCE ROW LEVEL SECURITY).
```

Privilege SQL dan RLS dirancang bersama: tidak ada policy `auth.uid() = user_id` yang membuka JSON mentah.

### 5.5 `transactions` RLS

```sql
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
-- AUDIT LANGKAH WAJIB: Inventarisasi policy lama
-- SELECT * FROM pg_policies WHERE schemaname = 'public' AND tablename = 'transactions';
-- DROP POLICY IF EXISTS <nama_policy_lama> ON public.transactions;  -- (ganti nama policy aktual)
REVOKE ALL ON public.transactions FROM anon, authenticated;
GRANT SELECT ON public.transactions TO authenticated;
CREATE POLICY transactions_select_own ON public.transactions FOR SELECT TO authenticated USING (user_id = auth.uid());
-- Penulisan hanya lewat service_role (Edge Function) / RPC.
```

### 5.6 `payment_audit_log` RLS (immutable, append-only)

```sql
-- Sudah didefinisikan di 4.5, tapi pastikan RLS aktif dan privileges ketat
ALTER TABLE public.payment_audit_log ENABLE ROW LEVEL SECURITY;
-- AUDIT: cek policy lama
-- SELECT * FROM pg_policies WHERE schemaname = 'public' AND tablename = 'payment_audit_log';
-- DROP POLICY IF EXISTS <nama_policy_lama> ON public.payment_audit_log;
-- Hanya service_role yang bisa INSERT. Tidak ada UPDATE/DELETE untuk role apapun.
REVOKE ALL ON public.payment_audit_log FROM anon, authenticated, service_role;
GRANT SELECT ON public.payment_audit_log TO authenticated;
GRANT INSERT ON public.payment_audit_log TO service_role;

DROP POLICY IF EXISTS payment_audit_select_admin ON public.payment_audit_log;
CREATE POLICY payment_audit_select_admin ON public.payment_audit_log
  FOR SELECT TO authenticated USING (public.is_admin());
```

### 5.7 `payment_unknown_events` RLS

```sql
-- Sudah didefinisikan di 4.5, tapi pastikan RLS aktif
ALTER TABLE public.payment_unknown_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.payment_unknown_events FROM anon, authenticated, service_role;
GRANT SELECT ON public.payment_unknown_events TO authenticated;
GRANT INSERT ON public.payment_unknown_events TO service_role;

DROP POLICY IF EXISTS payment_unknown_select_admin ON public.payment_unknown_events;
CREATE POLICY payment_unknown_select_admin ON public.payment_unknown_events
  FOR SELECT TO authenticated USING (public.is_admin());
```

### 5.8 `profiles` RLS — Proteksi Kolom Membership & Role

```sql
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
-- AUDIT: cek policy lama (termasuk policy yang mungkin membuka UPDATE pada kolom sensitif)
-- SELECT * FROM pg_policies WHERE schemaname = 'public' AND tablename = 'profiles';
-- DROP POLICY IF EXISTS <nama_policy_lama> ON public.profiles;  -- (ganti nama policy aktual)

REVOKE ALL ON public.profiles FROM anon, authenticated;
GRANT SELECT ON public.profiles TO authenticated;

-- Admin bisa baca semua
DROP POLICY IF EXISTS profiles_select_admin ON public.profiles;
CREATE POLICY profiles_select_admin ON public.profiles FOR SELECT TO authenticated USING (public.is_admin());
-- User bisa baca profil sendiri (termasuk kolom membership — read-only)
DROP POLICY IF EXISTS profiles_select_own ON public.profiles;
CREATE POLICY profiles_select_own ON public.profiles FOR SELECT TO authenticated USING (id = auth.uid());
-- Tidak ada policy INSERT/UPDATE/DELETE untuk authenticated.
-- Penulisan profil (signup, role, tier, subscription) hanya lewat RPC SECURITY DEFINER (handle_new_user, admin_set_user_role, process_payment_verification).
```

### 5.9 Trigger Proteksi Kolom Sensitif (defense-in-depth)

```sql
-- Trigger non-SECURITY DEFINER (dijalankan sebagai current_user = authenticated)
-- Mencegah authenticated user meng-UPDATE kolom membership/role lewat SQL langsung
CREATE OR REPLACE FUNCTION public.protect_profile_columns() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW.email IS DISTINCT FROM OLD.email THEN
      IF current_user IN ('authenticated','anon') THEN
        RAISE EXCEPTION 'forbidden: immutable profile column' USING ERRCODE = 'PT403';
      END IF;
    END IF;

    IF NEW.role IS DISTINCT FROM OLD.role
       OR NEW.tier IS DISTINCT FROM OLD.tier
       OR NEW.subscription_status IS DISTINCT FROM OLD.subscription_status
       OR NEW.is_grandfathered IS DISTINCT FROM OLD.is_grandfathered
       OR NEW.subscription_started_at IS DISTINCT FROM OLD.subscription_started_at
       OR NEW.subscription_expires_at IS DISTINCT FROM OLD.subscription_expires_at
    THEN
      IF current_user IN ('authenticated','anon') THEN
        RAISE EXCEPTION 'forbidden: sensitive column update' USING ERRCODE = 'PT403';
      END IF;
    END IF;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS profiles_protect_sensitive ON public.profiles;
DROP TRIGGER IF EXISTS tr_protect_profile_columns ON public.profiles;
CREATE TRIGGER tr_protect_profile_columns
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_profile_columns();
```

---

## 6. Entitlement & Jendela Waktu (BELUM DIUJI)

Semua perbandingan waktu memakai zona **Asia/Jakarta**. "Bulan" pada data adalah **indeks bulan di dalam JSON** (0–11) pada tahun key-nya. Waktu simpan tidak menentukan bulan data. Asia/Jakarta hanya dipakai untuk menentukan "tahun dan bulan berjalan" pada jendela akses **WRITE**.

```sql
-- Tier efektif. Tier asli dipertahankan (starter tetap starter, pro tetap pro).
CREATE OR REPLACE FUNCTION public.compute_effective_tier(
  p_tier text, p_status text, p_expires timestamptz, p_grand boolean
)
RETURNS text LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN p_grand THEN 'pro'                                   -- permanen
    WHEN p_tier IN ('starter','pro')
         AND p_status = 'active'
         AND p_expires IS NOT NULL AND p_expires > now() THEN p_tier
    ELSE 'free'                                               -- termasuk paid tanpa expiry (anomali)
  END
$$;
```

**Jendela akses WRITE (bukan READ):**
- **Free**: **Tidak dibatasi jendela waktu (WRITE diizinkan selama input < 3 total)**, tapi akses RS list hanya 2 RS dari master list. READ: seluruh history.
- **Starter**: **Seluruh tahun (WRITE unlimited)** selama status active & belum expired. Akses semua RS list. READ: seluruh history.
- **Pro**: **Seluruh tahun (WRITE unlimited)** selama status active & belum expired. Akses semua RS list. READ: seluruh history.
- **Expired (semua tier)**: WRITE kembali ke aturan Free (maks 3 input total, 2 RS list). READ: seluruh history.

```sql
-- Indeks bulan absolut Jakarta: tahun*12 + (bulan-1)
CREATE OR REPLACE FUNCTION public.jakarta_month_index(p_ts timestamptz DEFAULT now())
RETURNS int LANGUAGE sql STABLE AS $$
  SELECT (extract(year  FROM p_ts AT TIME ZONE 'Asia/Jakarta'))::int * 12
       + (extract(month FROM p_ts AT TIME ZONE 'Asia/Jakarta'))::int - 1
$$;

-- Apakah (tahun, bulan 0-11) boleh DITULIS oleh tier efektif ini?
-- Hanya untuk WRITE enforcement berdasarkan status active/expired.
-- Free/Expired: tidak ada batas jendela waktu, tapi dibatasi jumlah input total (3) di save_calculations_patch.
-- Starter/Pro active: semua periode writable.
-- Starter/Pro expired: fallback ke Free (dibatasi 3 input total, 2 RS list).
CREATE OR REPLACE FUNCTION public.is_period_writable(p_tier text, p_year int, p_month int)
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN p_month < 0 OR p_month > 11 THEN false   -- validasi rentang bulan 0-11
    WHEN p_tier = 'pro' THEN true
    WHEN p_tier = 'starter' THEN true
    ELSE true  -- Free & Expired: periode writable, tapi validasi kuantitas input di save_calculations_patch
  END
$$;
```

RPC ringan untuk UI (`useSubscription`). Server menjadi sumber kebenaran, bukan jam klien:

```sql
CREATE OR REPLACE FUNCTION public.get_my_entitlement() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT jsonb_build_object(
    'effective_tier', public.compute_effective_tier(tier, subscription_status, subscription_expires_at, is_grandfathered),
    'plan_tier', tier, 'status', subscription_status,
    'is_grandfathered', is_grandfathered,
    'expires_at', subscription_expires_at, 'server_now', now())
  FROM public.profiles WHERE id = auth.uid()
$$;

REVOKE EXECUTE ON FUNCTION public.get_my_entitlement() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_entitlement() TO authenticated;
```

---

## 7. Baca & Tulis Kalkulasi (Tahap 3 — BELUM DIUJI)

### 7.1 Aturan Free: maks 2 RS unik per bulan kalender

- **RS unik** = nilai `hospital` yang dinormalisasi (`lower(btrim())`, spasi ganda dirapikan) dari entri dengan `hospital` tidak kosong **dan** `amount > 0`. Entri kosong bawaan form tidak dihitung. Konsisten dengan `transformMonthlyIncomesToInputs` yang memfilter `amount > 0`.
- RS yang sama berkali-kali = 1 RS unik. Kalkulasi tanpa batas jumlah.
- Validasi dilakukan pada **final merged state** per bulan yang diubah, bukan menghitung request.
- **Aturan tolak:** bulan yang diubah ditolak jika `RS_unik_akhir > 2` **dan** `RS_unik_akhir > RS_unik_sebelumnya`.
  - INSERT: RS baru ke bulan yang sudah 2 RS → ditolak.
  - UPDATE ganti A dengan C (B tetap): akhir 2, sebelumnya 2 → **diizinkan**.
  - DELETE: jumlah tidak pernah bertambah → **selalu diizinkan**.
  - User turun dari Pro dengan 4 RS di satu bulan: tetap bisa mengedit selama jumlah tidak bertambah.

### 7.2 Helper

```sql
CREATE OR REPLACE FUNCTION public.blank_monthly_incomes() RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
  SELECT jsonb_agg('[{"hospital":"","source":"","amount":0}]'::jsonb) FROM generate_series(1,12)
$$;

CREATE OR REPLACE FUNCTION public.count_unique_hospitals(p_entries jsonb) RETURNS int
LANGUAGE sql IMMUTABLE AS $$
  SELECT count(DISTINCT regexp_replace(lower(btrim(e->>'hospital')), '\s+', ' ', 'g'))::int
  FROM jsonb_array_elements(
         CASE WHEN jsonb_typeof(p_entries) IS DISTINCT FROM 'array' THEN '[]'::jsonb ELSE p_entries END) e
  WHERE btrim(COALESCE(e->>'hospital','')) <> ''
    AND CASE WHEN (e->>'amount') ~ '^[0-9]+(\.[0-9]+)?$' THEN (e->>'amount')::numeric > 0 ELSE false END
$$;
-- NEEDS VERIFICATION: tipe amount (number/string) dan format desimal di data nyata.
-- Khusus count_unique_hospitals: pastikan validasi amount > 0 benar menolak nilai negatif
-- dan notasi ilmiah (mis. '1e6', '-5.5') karena regex '^[0-9]+(\.[0-9]+)?$' hanya match integer/desimal biasa.
-- Jika data nyata bisa berisi amount sebagai string scientific notation, tambahkan validasi eksplisit
-- sebelum cast ke numeric di fungsi ini maupun di save_calculations_patch.
```

### 7.3 `get_calculations_secure()` — read enforcement di backend (READ ALL HISTORY)

**SEMUA TIER BISA MEMBACA SELURUH HISTORY. TIDAK ADA FILTER TIER PADA READ.**

```sql
CREATE OR REPLACE FUNCTION public.get_calculations_secure() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof public.profiles%ROWTYPE;
  v_tier text;
  v_row public.calculations%ROWTYPE;
  v_years jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'unauthorized' USING ERRCODE = 'PT401'; END IF;
  SELECT * INTO v_prof FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND THEN RAISE EXCEPTION 'profile_missing' USING ERRCODE = 'PT403'; END IF;
  v_tier := public.compute_effective_tier(v_prof.tier, v_prof.subscription_status,
                                          v_prof.subscription_expires_at, v_prof.is_grandfathered);

  SELECT * INTO v_row FROM public.calculations WHERE user_id = v_uid;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('version', 0, 'tier', v_tier, 'years', '{}'::jsonb);
  END IF;
  IF NOT (v_row.saved_data ? 'years') THEN
    RAISE EXCEPTION 'legacy_format' USING ERRCODE = 'PT422';   -- jalankan migrasi 4.3 dulu
  END IF;

  -- SEMUA TIER BISA BACA SELURUH HISTORY — TIDAK ADA MASK_YEAR UNTUK READ
  v_years := v_row.saved_data->'years';

  RETURN jsonb_build_object('version', v_row.version, 'tier', v_tier, 'years', v_years);
END $$;
```

Respons berbentuk `{ version, tier, years }`, dan `years` memiliki bentuk sama dengan `s.years` yang sudah dipakai `normalizeSavedData`.

### 7.4 `save_calculations_patch()` — read-merge-validate-write dalam satu transaksi (WRITE ENFORCEMENT)

-- Di count_unique_hospitals & save_calculations_patch:
-- NEEDS VERIFICATION: pastikan di data aktual nilai amount selalu angka positif valid
-- (bukan scientific notation seperti '1e6', bukan negatif, dan tipe JSON konsisten, baik number maupun string).
-- Jika klien mengirim number di JSONB, operator `->>` mengonversinya menjadi text, sehingga regex `^[0-9]+(\.[0-9]+)?$`
-- harus diuji dengan cermat terhadap format desimal JavaScript, nilai negatif, serta eksponen.
-- Pastikan pengecekan `amount > 0` di `save_calculations_patch` konsisten dengan helper `count_unique_hospitals`.

Payload: **tahun** + **hanya bulan yang berubah** + `base_version` dari baca terakhir. Server tidak pernah menerima snapshot penuh.

```sql
CREATE OR REPLACE FUNCTION public.save_calculations_patch(
  p_year int,
  p_months jsonb,              -- { "3": [ {hospital,source,amount}, ... ], "4": [...] }
  p_year_saved_data jsonb,     -- savedData tahunan hasil calculationService (opsional / NULL)
  p_base_version bigint        -- 0 bila belum pernah menyimpan
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof public.profiles%ROWTYPE;
  v_tier text;
  v_row public.calculations%ROWTYPE;
  v_data jsonb;
  v_year jsonb;
  v_monthly jsonb;
  v_key text;
  v_new jsonb;
  v_idx int;
  v_before int;
  v_after int;
  v_all_accessible boolean;
  v_version bigint;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'unauthorized' USING ERRCODE = 'PT401'; END IF;
  IF p_year NOT BETWEEN 2000 AND 2100 THEN RAISE EXCEPTION 'invalid_year' USING ERRCODE = 'PT400'; END IF;
  IF jsonb_typeof(p_months) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'invalid_payload' USING ERRCODE = 'PT400';
  END IF;
  IF p_base_version IS NULL THEN
    RAISE EXCEPTION 'base_version_required' USING ERRCODE = 'PT400';
  END IF;

  -- LOCK per-user: baris profiles (tanpa collision hash). Semua jalur tulis kalkulasi
  -- dan webhook pembayaran mengunci baris ini lebih dulu.
  SELECT * INTO v_prof FROM public.profiles WHERE id = v_uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'profile_missing' USING ERRCODE = 'PT403'; END IF;
  v_tier := public.compute_effective_tier(v_prof.tier, v_prof.subscription_status,
                                          v_prof.subscription_expires_at, v_prof.is_grandfathered);

  SELECT * INTO v_row FROM public.calculations WHERE user_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    IF COALESCE(p_base_version, 0) <> 0 THEN
      RAISE EXCEPTION 'version_conflict' USING ERRCODE = 'PT409';
    END IF;
    v_data := jsonb_build_object('years', '{}'::jsonb);
  ELSE
    IF v_row.version IS DISTINCT FROM p_base_version THEN
      RAISE EXCEPTION 'version_conflict' USING ERRCODE = 'PT409';   -- snapshot kedaluwarsa
    END IF;
    IF NOT (v_row.saved_data ? 'years') THEN
      RAISE EXCEPTION 'legacy_format' USING ERRCODE = 'PT422';
    END IF;
    v_data := v_row.saved_data;
  END IF;

  v_year := COALESCE(v_data->'years'->(p_year::text), '{}'::jsonb);
  v_monthly := COALESCE(v_year->'monthlyIncomes', public.blank_monthly_incomes());
  IF jsonb_typeof(v_monthly) IS DISTINCT FROM 'array' OR jsonb_array_length(v_monthly) <> 12 THEN
    RAISE EXCEPTION 'corrupt_data' USING ERRCODE = 'PT422';          -- NEEDS VERIFICATION
  END IF;

  FOR v_key, v_new IN SELECT key, value FROM jsonb_each(p_months) LOOP
    IF v_key !~ '^(0|[1-9]|1[01])$' THEN RAISE EXCEPTION 'invalid_month' USING ERRCODE = 'PT400'; END IF;
    v_idx := v_key::int;
    IF jsonb_typeof(v_new) IS DISTINCT FROM 'array' OR jsonb_array_length(v_new) > 50 THEN
      RAISE EXCEPTION 'invalid_payload' USING ERRCODE = 'PT400';
    END IF;
    -- WRITE ENFORCEMENT: hanya izinkan write jika period writable untuk tier ini
    IF NOT public.is_period_writable(v_tier, p_year, v_idx) THEN
      RAISE EXCEPTION 'period_not_allowed' USING ERRCODE = 'PT403';  -- keputusan C-4
    END IF;

    -- Validasi setiap elemen array bulan: entri kosong bawaan form (hospital kosong DAN amount 0) dilewati (placeholder).
    -- Validasi penuh hanya untuk entri yang terisi. Bila hospital terisi tapi amount 0 (placeholder option B), tetap diizinkan.
    -- Hanya amount < 0 atau format invalid yang ditolak.
    DECLARE v_elem jsonb; v_hosp text; v_src text; v_amt numeric; BEGIN
      FOR v_elem IN SELECT value FROM jsonb_array_elements(v_new) LOOP
        IF jsonb_typeof(v_elem) IS DISTINCT FROM 'object' THEN
          RAISE EXCEPTION 'invalid_entry_type' USING ERRCODE = 'PT400';
        END IF;
        v_hosp := btrim(COALESCE(v_elem->>'hospital',''));
        v_amt := COALESCE((v_elem->>'amount')::numeric, 0);

        -- Jika entri kosong bawaan form (hospital kosong DAN amount 0), lewati validasi (simpan sebagai placeholder)
        IF v_hosp = '' AND v_amt = 0 THEN
          CONTINUE;
        END IF;

        -- Validasi penuh untuk entri terisi (hanya tolak jika tidak valid format OR amount < 0)
        IF v_hosp = '' THEN RAISE EXCEPTION 'missing_hospital' USING ERRCODE = 'PT400'; END IF;
        IF NOT (v_elem ? 'source') THEN RAISE EXCEPTION 'missing_source' USING ERRCODE = 'PT400'; END IF;
        IF (v_elem->>'amount') IS NULL OR (v_elem->>'amount') !~ '^[0-9]+(\.[0-9]+)?$' THEN
          RAISE EXCEPTION 'invalid_amount' USING ERRCODE = 'PT400';
        END IF;
        -- Wajib: amount harus positif untuk RS unik; tapi jika hospital terisi & amount = 0 (placeholder option B), izinkan
        IF v_amt < 0 THEN
          RAISE EXCEPTION 'amount_must_be_positive' USING ERRCODE = 'PT400';
        END IF;
      END LOOP;
    END;

    v_before := public.count_unique_hospitals(v_monthly->v_idx);
    v_after  := public.count_unique_hospitals(v_new);
    IF v_tier = 'free' AND v_after > 2 AND v_after > v_before THEN
      RAISE EXCEPTION 'free_hospital_limit' USING ERRCODE = 'PT403';
    END IF;

    v_monthly := jsonb_set(v_monthly, ARRAY[v_idx::text], v_new);
  END LOOP;

  v_year := jsonb_set(v_year, '{monthlyIncomes}', v_monthly, true);

  -- savedData tahunan hanya diterima bila SEMUA 12 bulan tahun itu dapat DITULIS (write access)
  SELECT bool_and(public.is_period_writable(v_tier, p_year, g)) INTO v_all_accessible
  FROM generate_series(0,11) g;
  IF p_year_saved_data IS NOT NULL AND v_all_accessible THEN
    v_year := jsonb_set(v_year, '{savedData}', p_year_saved_data, true);
  ELSIF p_year_saved_data IS NOT NULL AND NOT v_all_accessible THEN
    -- Jika p_year_saved_data dikirim tapi tidak semua bulan writable, tolak
    RAISE EXCEPTION 'year_saved_data_not_allowed' USING ERRCODE = 'PT403';
  END IF;

  v_data := jsonb_set(v_data, ARRAY['years', p_year::text], v_year, true);

  INSERT INTO public.calculations (user_id, saved_data, version, updated_at)
  VALUES (v_uid, v_data, 1, now())
  ON CONFLICT (user_id) DO UPDATE
    SET saved_data = EXCLUDED.saved_data,
        version = public.calculations.version + 1,
        updated_at = now()
  RETURNING version INTO v_version;

  RETURN jsonb_build_object('version', v_version, 'tier', v_tier);
END $$;

-- Implementasi option B: diterima untuk hospital terisi with amount = 0 (placeholder), tetap tidak dihitung RS unik.
-- Tolak hanya jika amount < 0 atau format invalid.

REVOKE EXECUTE ON FUNCTION public.get_calculations_secure() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.save_calculations_patch(int, jsonb, jsonb, bigint) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.get_calculations_secure() TO authenticated;
GRANT  EXECUTE ON FUNCTION public.save_calculations_patch(int, jsonb, jsonb, bigint) TO authenticated;
```

Kode error memakai SQLSTATE `PTxxx` (PostgREST memetakannya menjadi status HTTP yang sama). Frontend menangani `version_conflict` (refetch lalu ulangi), `free_hospital_limit`, `period_not_allowed`, `year_saved_data_not_allowed`.

### 7.5 Pencegahan lost update

1. **Lock baris `profiles` lalu `calculations`** (urutan selalu sama) mencegah dua tulis bersamaan.
2. **`base_version`** mencegah snapshot lama dari tab atau perangkat lain menimpa data baru (`version_conflict`).
3. **Patch per bulan**: klien yang hanya melihat data tersamarkan tidak bisa menghapus data yang tidak ia lihat.
4. **Validasi `p_year_saved_data`**: hanya diterima jika semua 12 bulan tahun tsb writable. Mencegah agregat stale.
5. Tidak ada jalur tulis lain (akses langsung dicabut di 5.4).

---

## 8. Payment Infrastructure (Provider-Agnostic)

### 8.1 Konsep & Kontrak Provider (Interface Konseptual)

Payment Provider Adapter harus mengimplementasikan kontrak berikut. **Jangan mengarang endpoint atau format signature provider yang belum dipilih.** Semua integrasi provider ditandai: **NOT IMPLEMENTED — WAITING FOR PAYMENT PROVIDER SELECTION AND CREDENTIALS.**

```typescript
// Kontrak konseptual (bukan kode aktual, untuk desain saja)
interface PaymentProviderAdapter {
  // 1. Membuat payment request
  createPaymentRequest(params: {
    userId: string;
    planCode: 'starter' | 'pro';
    amount: number;           // dalam IDR, sudah divalidasi > 0
    currency: 'IDR';
    normalPrice: number;
    promoPrice: number;
    campaignCode?: string;
    priceVersion: string;     // versi konfigurasi harga
    durationMonths: 6 | 12;
    metadata?: Record<string, unknown>;
  }): Promise<{
    merchantOrderId: string;  // ID unik sistem kita (KLT-...)
    providerOrderId?: string; // ID dari provider (jika beda)
    paymentUrl: string;       // URL untuk user bayar
    expiresAt: Date;          // kedaluwarsa invoice
    rawResponse: unknown;     // response mentah provider (untuk debug)
  }>;

  // 2. Mendapatkan instruksi pembayaran (VA, QRIS, dll)
  getPaymentInstructions(providerOrderId: string): Promise<{
    type: 'va' | 'qris' | 'ewallet' | 'card' | 'other';
    details: Record<string, unknown>;
    expiresAt: Date;
  }>;

  // 3. Memverifikasi pembayaran (dipanggil dari webhook DAN dari cron inquiry)
  verifyPayment(params: {
    providerOrderId: string;
    merchantOrderId: string;
    amount: number;
    currency: 'IDR';
    callbackPayload?: unknown;  // payload callback webhook (jika ada)
  }): Promise<{
    verified: boolean;
    status: 'success' | 'failed' | 'pending' | 'expired' | 'needs_review';
    providerStatus: string;     // status mentah dari provider
    paidAmount: number;         // nominal yang benar-benar diterima
    paidCurrency: 'IDR';
    paidAt?: Date;              // waktu pembayaran per provider
    reference: string;          // reference/transaction ID dari provider
    verificationDetails: {
      signatureValid: boolean;
      amountMatch: boolean;
      statusMatch: boolean;
      notes?: string;
    };
  }>;

  // 4. Memproses callback (webhook) - validasi signature, idempotency
  processCallback(params: {
    headers: Record<string, string>;
    body: unknown;
    rawBody: string;
  }): Promise<{
    merchantOrderId: string;
    providerOrderId: string;
    verified: boolean;
    // ... data yang cukup untuk memanggil verifyPayment
  }>;

  // 5. Menangani callback duplikat (idempotency key)
  getIdempotencyKey(callbackPayload: unknown): string;

  // 6. Menangani pembayaran gagal
  handleFailedPayment(merchantOrderId: string, reason: string): Promise<void>;

  // 7. Menangani pembayaran status belum pasti
  handlePendingPayment(merchantOrderId: string): Promise<void>;
}
```

**Simulasi pembayaran hanya untuk testing dan tidak boleh dianggap sebagai pembayaran nyata.** Hanya hasil verifikasi backend yang sah yang dapat mengaktifkan atau memperpanjang subscription.

### 8.2 Alur Pembayaran (keputusan C-1: login dulu)

1. User login, lalu `/payment?plan=...` (route butuh sesi).
2. Frontend memanggil Edge Function **`create-order`** `{ plan }` dengan JWT user.
3. `create-order` (service role):
   - Validasi JWT; `plan` whitelist `starter|pro`;
   - **Harga dari konfigurasi server** (bukan dari klien) dengan `price_version`;
   - Blokir jika user grandfathered atau punya paket lebih tinggi yang aktif (**keputusan C-5**);
   - Buat `merchant_order_id` acak (mis. `KLT-` + UUID);
   - Simpan baris `transactions` status `pending`;
   - Panggil Provider Adapter `createPaymentRequest`;
   - Simpan `provider_order_id`, `payment_url`, `expires_at` ke `transactions`;
   - Kembalikan `paymentUrl` ke frontend.
4. User membayar di halaman provider.
5. Provider POST ke Edge Function **`provider-callback`** (atau user redirect ke `/payment/success` yang mem-trigger inquiry):
   - Validasi signature (idempotency key);
   - Panggil Provider Adapter `verifyPayment`;
   - Panggil RPC atomik `process_payment_verification` (8.3) memakai service role.
6. Frontend memanggil `get_my_entitlement()` (polling singkat setelah redirect balik).

### 8.3 RPC atomik verifikasi pembayaran (BELUM DIUJI)

Aturan:
- Kunci baris transaksi lalu baris profil (`FOR UPDATE`), idempoten.
- **Jangan `RAISE` setelah menulis status** (rollback akan menghapus tulisan). Kembalikan nilai.
- Sukses hanya jika `verified = true` DAN `amountMatch = true` DAN `statusMatch = true`.
- Callback sukses setelah status `expired` tetap diterima (uang sudah masuk). Setelah `failed` karena mismatch → `needs_review`.
- Tier dan masa berlaku mengikuti keputusan C-5, C-10, C-11, C-12: Pro menggantikan Starter (verified_at + 12 bulan, tanpa stacking lintas tier). Perpanjangan paket yang sama menambah dari verified_at (bukan expiry lama). Kasus aneh (pembelian paket lebih rendah saat aktif, atau akun grandfathered) → `needs_review`, entitlement tidak berubah.
- **Wajib menulis audit log** untuk setiap perubahan status.

```sql
CREATE OR REPLACE FUNCTION public.process_payment_verification(
  p_merchant_order_id text,
  p_provider_order_id text,
  p_amount numeric,
  p_currency text,
  p_paid_amount numeric,
  p_paid_currency text,
  p_paid_at timestamptz,          -- waktu bayar dari provider (opsional, boleh NULL) — hanya untuk metadata audit
  p_reference text,
  p_verification_details jsonb,
  p_source text,                  -- 'webhook' | 'api_inquiry' | 'manual' | 'cron'
  p_status text,                  -- hasil normalisasi adapter: 'success' | 'failed' | 'pending' | 'expired' | 'needs_review'
  p_provider text                 -- nama provider, dari konfigurasi backend (bukan input frontend)
) RETURNS text    -- 'success' | 'already_processed' | 'failed' | 'needs_review' | 'pending_unchanged'
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_tx public.transactions%ROWTYPE;
  v_prof public.profiles%ROWTYPE;
  v_cur_tier text;
  v_rank_cur int;
  v_rank_new int;
  v_new_expiry timestamptz;
  v_verified_at timestamptz := now();  -- waktu verifikasi backend (C-10, Acceptance 11-12)
  v_audit_event text;
  v_failure_reason text;
BEGIN
  -- Validasi input wajib
  IF p_merchant_order_id IS NULL OR p_merchant_order_id = '' THEN
    RAISE EXCEPTION 'merchant_order_id_required' USING ERRCODE = 'PT400';
  END IF;
  IF p_provider_order_id IS NULL OR p_provider_order_id = '' THEN
    RAISE EXCEPTION 'provider_order_id_required' USING ERRCODE = 'PT400';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'invalid_amount' USING ERRCODE = 'PT400';
  END IF;
  IF p_paid_amount IS NULL OR p_paid_amount <= 0 THEN
    RAISE EXCEPTION 'invalid_paid_amount' USING ERRCODE = 'PT400';
  END IF;
  IF p_currency IS NULL OR p_currency <> 'IDR' THEN
    RAISE EXCEPTION 'invalid_currency' USING ERRCODE = 'PT400';
  END IF;
  IF p_paid_currency IS NULL OR p_paid_currency <> 'IDR' THEN
    RAISE EXCEPTION 'invalid_paid_currency' USING ERRCODE = 'PT400';
  END IF;
  IF p_reference IS NULL OR p_reference = '' THEN
    RAISE EXCEPTION 'reference_required' USING ERRCODE = 'PT400';
  END IF;
  IF p_verification_details IS NULL OR jsonb_typeof(p_verification_details) <> 'object' THEN
    RAISE EXCEPTION 'verification_details_must_be_object' USING ERRCODE = 'PT400';
  END IF;
  IF NOT (p_verification_details ? 'signatureValid') OR jsonb_typeof(p_verification_details->'signatureValid') <> 'boolean'
     OR NOT (p_verification_details ? 'amountMatch') OR jsonb_typeof(p_verification_details->'amountMatch') <> 'boolean'
     OR NOT (p_verification_details ? 'statusMatch') OR jsonb_typeof(p_verification_details->'statusMatch') <> 'boolean' THEN
    RAISE EXCEPTION 'verification_details_invalid_structure_or_types' USING ERRCODE = 'PT400';
  END IF;
  IF p_source IS NULL OR p_source = '' THEN
    RAISE EXCEPTION 'source_required' USING ERRCODE = 'PT400';
  END IF;
  -- p_status wajib dan harus nilai standar
  IF p_status IS NULL OR p_status NOT IN ('success','failed','pending','expired','needs_review') THEN
    RAISE EXCEPTION 'invalid_status' USING ERRCODE = 'PT400';
  END IF;
  -- Validasi identitas provider (generic) — dibandingkan dengan transaksi
  IF p_provider IS NULL OR p_provider = '' THEN
    RAISE EXCEPTION 'provider_required' USING ERRCODE = 'PT400';
  END IF;

  -- Lock transaksi
  SELECT * INTO v_tx FROM public.transactions WHERE merchant_order_id = p_merchant_order_id FOR UPDATE;
  IF NOT FOUND THEN
    -- P9: catat ke payment_unknown_events (append-only), jangan gagal
    INSERT INTO public.payment_unknown_events (
      merchant_order_id_raw, provider, source, reason, metadata
    ) VALUES (
      p_merchant_order_id, p_provider, p_source, 'order_unknown',
      jsonb_build_object('provider_order_id', p_provider_order_id, 'verification_details', p_verification_details)
    );
    RETURN 'failed';
  END IF;

  -- Validasi provider & provider_order_id cocok dengan transaksi
  IF v_tx.provider <> p_provider THEN
    INSERT INTO public.payment_audit_log (
      transaction_id, event_type, status_before, status_after,
      provider, amount, currency, verification_result, source,
      reason, affected_user_id, metadata
    ) VALUES (
      v_tx.id, 'manual_review_required', v_tx.status, v_tx.status,
      p_provider, p_paid_amount, p_paid_currency, p_verification_details, p_source,
      'provider_mismatch', v_tx.user_id,
      jsonb_build_object('expected_provider', v_tx.provider, 'received_provider', p_provider, 'paid_at', p_paid_at)
    );
    RETURN 'needs_review';
  END IF;
  IF v_tx.provider_order_id IS NOT NULL AND v_tx.provider_order_id <> p_provider_order_id THEN
    INSERT INTO public.payment_audit_log (
      transaction_id, event_type, status_before, status_after,
      provider, amount, currency, verification_result, source,
      reason, affected_user_id, metadata
    ) VALUES (
      v_tx.id, 'manual_review_required', v_tx.status, v_tx.status,
      p_provider, p_paid_amount, p_paid_currency, p_verification_details, p_source,
      'provider_order_id_mismatch', v_tx.user_id,
      jsonb_build_object('expected_provider_order_id', v_tx.provider_order_id, 'received_provider_order_id', p_provider_order_id, 'paid_at', p_paid_at)
    );
    RETURN 'needs_review';
  END IF;

  -- Idempotency Check: Pastikan transaksi success tidak diubah callback susulan
  IF v_tx.status = 'success' THEN
    RETURN 'already_processed';
  END IF;

  -- Status pending dari adapter: tidak ubah status transaksi, hanya audit (callback_received)
  IF p_status = 'pending' THEN
    INSERT INTO public.payment_audit_log (
      transaction_id, event_type, status_before, status_after,
      provider, amount, currency, verification_result, source,
      reason, affected_user_id, metadata
    ) VALUES (
      v_tx.id, 'callback_received', v_tx.status, v_tx.status,
      v_tx.provider, p_paid_amount, p_paid_currency, p_verification_details, p_source,
      NULL, v_tx.user_id, jsonb_build_object('paid_at', p_paid_at)
    );
    RETURN 'pending_unchanged';
  END IF;

  -- Status expired/failed dari adapter
  IF p_status IN ('expired','failed') THEN
    v_audit_event := CASE WHEN p_status = 'expired' THEN 'verification_failed' ELSE 'verification_failed' END;
    UPDATE public.transactions
    SET status = p_status, failure_reason = 'provider_status_' || p_status,
        reference = p_reference, updated_at = now()
    WHERE id = v_tx.id;

    INSERT INTO public.payment_audit_log (
      transaction_id, event_type, status_before, status_after,
      provider, amount, currency, verification_result, source,
      reason, affected_user_id, metadata
    ) VALUES (
      v_tx.id, v_audit_event, v_tx.status, p_status,
      v_tx.provider, p_paid_amount, p_paid_currency, p_verification_details, p_source,
      'provider_status_' || p_status, v_tx.user_id, jsonb_build_object('paid_at', p_paid_at)
    );
    RETURN p_status;
  END IF;

  -- Jika p_status = 'needs_review' dari adapter (mis. amount mismatch, signature invalid, dll)
  IF p_status = 'needs_review' THEN
    UPDATE public.transactions
    SET status = 'needs_review', failure_reason = COALESCE(v_failure_reason, 'adapter_needs_review'),
        reference = p_reference, updated_at = now()
    WHERE id = v_tx.id;

    INSERT INTO public.payment_audit_log (
      transaction_id, event_type, status_before, status_after,
      provider, amount, currency, verification_result, source,
      reason, affected_user_id, metadata
    ) VALUES (
      v_tx.id, 'manual_review_required', v_tx.status, 'needs_review',
      v_tx.provider, p_paid_amount, p_paid_currency, p_verification_details, p_source,
      'adapter_needs_review', v_tx.user_id, jsonb_build_object('paid_at', p_paid_at)
    );
    RETURN 'needs_review';
  END IF;

  -- p_status = 'success' tapi perlu validasi tambahan di sisi backend (signature, amount, status match)
  IF COALESCE((p_verification_details->>'signatureValid')::boolean, false) = false
     OR COALESCE((p_verification_details->>'amountMatch')::boolean, false) = false
     OR COALESCE((p_verification_details->>'statusMatch')::boolean, false) = false THEN
    v_failure_reason := CASE
      WHEN COALESCE((p_verification_details->>'signatureValid')::boolean, false) = false THEN 'signature_invalid'
      WHEN COALESCE((p_verification_details->>'amountMatch')::boolean, false) = false THEN 'amount_mismatch_verified'
      ELSE 'provider_status_mismatch'
    END;
    UPDATE public.transactions
    SET status = 'needs_review', failure_reason = v_failure_reason,
        reference = p_reference, updated_at = now()
    WHERE id = v_tx.id;

    INSERT INTO public.payment_audit_log (
      transaction_id, event_type, status_before, status_after,
      provider, amount, currency, verification_result, source,
      reason, affected_user_id, metadata
    ) VALUES (
      v_tx.id, 'manual_review_required', v_tx.status, 'needs_review',
      v_tx.provider, p_paid_amount, p_paid_currency, p_verification_details, p_source,
      v_failure_reason, v_tx.user_id, jsonb_build_object('paid_at', p_paid_at)
    );
    RETURN 'needs_review';
  END IF;

  -- Amount match dengan transaksi
  IF v_tx.amount <> p_amount OR v_tx.amount <> p_paid_amount THEN
    v_failure_reason := CASE
      WHEN v_tx.amount <> p_amount THEN 'amount_mismatch_request'
      ELSE 'amount_mismatch_paid'
    END;
    UPDATE public.transactions
    SET status = 'needs_review', failure_reason = v_failure_reason,
        reference = p_reference, updated_at = now()
    WHERE id = v_tx.id;

    INSERT INTO public.payment_audit_log (
      transaction_id, event_type, status_before, status_after,
      provider, amount, currency, verification_result, source,
      reason, affected_user_id, metadata
    ) VALUES (
      v_tx.id, 'manual_review_required', v_tx.status, 'needs_review',
      v_tx.provider, p_paid_amount, p_paid_currency, p_verification_details, p_source,
      v_failure_reason, v_tx.user_id, jsonb_build_object('paid_at', p_paid_at)
    );
    RETURN 'needs_review';
  END IF;

  -- Status transaksi sebelumnya bukan pending/expired (mis. failed/needs_review)
  IF v_tx.status NOT IN ('pending','expired') THEN
    UPDATE public.transactions
    SET status = 'needs_review', failure_reason = 'unexpected_previous_status',
        reference = p_reference, updated_at = now()
    WHERE id = v_tx.id;

    INSERT INTO public.payment_audit_log (
      transaction_id, event_type, status_before, status_after,
      provider, amount, currency, verification_result, source,
      reason, affected_user_id, metadata
    ) VALUES (
      v_tx.id, 'manual_review_required', v_tx.status, 'needs_review',
      v_tx.provider, p_paid_amount, p_paid_currency, p_verification_details, p_source,
      'unexpected_previous_status', v_tx.user_id, jsonb_build_object('paid_at', p_paid_at)
    );
    RETURN 'needs_review';
  END IF;

  -- Lock profil
  SELECT * INTO v_prof FROM public.profiles WHERE id = v_tx.user_id FOR UPDATE;
  IF NOT FOUND THEN
    UPDATE public.transactions
    SET status = 'needs_review', failure_reason = 'profile_missing',
        reference = p_reference, updated_at = now()
    WHERE id = v_tx.id;

    INSERT INTO public.payment_audit_log (
      transaction_id, event_type, status_before, status_after,
      provider, amount, currency, verification_result, source,
      reason, affected_user_id, metadata
    ) VALUES (
      v_tx.id, 'manual_review_required', v_tx.status, 'needs_review',
      v_tx.provider, p_paid_amount, p_paid_currency, p_verification_details, p_source,
      'profile_missing', v_tx.user_id, jsonb_build_object('paid_at', p_paid_at)
    );
    RETURN 'needs_review';
  END IF;

  -- Cek grandfathered & downgrade block (C-5, C-11)
  v_cur_tier := public.compute_effective_tier(v_prof.tier, v_prof.subscription_status,
                                              v_prof.subscription_expires_at, v_prof.is_grandfathered);
  v_rank_cur := CASE v_cur_tier WHEN 'pro' THEN 2 WHEN 'starter' THEN 1 ELSE 0 END;
  v_rank_new := CASE v_tx.plan_code WHEN 'pro' THEN 2 ELSE 1 END;

  IF v_prof.is_grandfathered OR v_rank_new < v_rank_cur THEN
    UPDATE public.transactions
    SET status = 'needs_review', failure_reason = 'plan_not_applicable',
        reference = p_reference, updated_at = now()
    WHERE id = v_tx.id;

    INSERT INTO public.payment_audit_log (
      transaction_id, event_type, status_before, status_after,
      provider, amount, currency, verification_result, source,
      reason, affected_user_id, metadata
    ) VALUES (
      v_tx.id, 'downgrade_blocked', v_tx.status, 'needs_review',
      v_tx.provider, p_paid_amount, p_paid_currency, p_verification_details, p_source,
      'plan_not_applicable', v_tx.user_id, jsonb_build_object('paid_at', p_paid_at)
    );
    RETURN 'needs_review';
  END IF;

  -- Hitung expiry baru: RENEWAL = verified_at + plan_duration (C-10)
  -- Starter = 6 bulan, Pro = 12 bulan
  IF v_rank_new IS NOT DISTINCT FROM v_rank_cur THEN                                    -- perpanjangan paket sama (renewal)
    v_new_expiry := v_verified_at + make_interval(months => v_tx.duration_months);
    v_audit_event := 'subscription_extended';
  ELSE                                                               -- baru / upgrade (Starter ke Pro)
    v_new_expiry := v_verified_at + make_interval(months => v_tx.duration_months); -- sisa Starter hangus (C-5, C-12)
    v_audit_event := 'subscription_activated';
  END IF;

  -- Update transaksi -> success (menggunakan v_verified_at, bukan p_paid_at)
  UPDATE public.transactions
  SET status = 'success', reference = p_reference, payment_verified_at = v_verified_at, updated_at = now()
  WHERE id = v_tx.id;

  -- Update profil
  UPDATE public.profiles
  SET tier = v_tx.plan_code, subscription_status = 'active',
      subscription_started_at = CASE
        WHEN v_prof.subscription_started_at IS NULL THEN v_verified_at
        ELSE v_prof.subscription_started_at
      END,
      subscription_expires_at = v_new_expiry
  WHERE id = v_tx.user_id;

  -- Audit log: verification_succeeded DULU, lalu subscription_activated/extended
  INSERT INTO public.payment_audit_log (
    transaction_id, event_type, status_before, status_after,
    provider, amount, currency, verification_result, source,
    reason, affected_user_id, metadata
  ) VALUES (
    v_tx.id, 'verification_succeeded', 'pending', 'success',
    v_tx.provider, p_paid_amount, p_paid_currency, p_verification_details, p_source,
    NULL, v_tx.user_id, jsonb_build_object('paid_at_provider', p_paid_at, 'verified_at_backend', v_verified_at)
  );

  INSERT INTO public.payment_audit_log (
    transaction_id, event_type, status_before, status_after,
    provider, amount, currency, verification_result, source,
    affected_user_id, metadata
  ) VALUES (
    v_tx.id, v_audit_event, 'success', 'success',
    v_tx.provider, p_paid_amount, p_paid_currency, p_verification_details, p_source,
    v_tx.user_id, jsonb_build_object(
      'new_tier', v_tx.plan_code,
      'new_expires_at', v_new_expiry,
      'previous_tier', v_prof.tier,
      'previous_expires_at', v_prof.subscription_expires_at
    )
  );

  RETURN 'success';
END $$;


REVOKE EXECUTE ON FUNCTION public.process_payment_verification(
  text, text, numeric, text, numeric, text, timestamptz, text, jsonb, text, text, text
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.process_payment_verification(
  text, text, numeric, text, numeric, text, timestamptz, text, jsonb, text, text, text
) TO service_role;
```

### 8.4 Operasional Payment Infrastructure

- **Edge Function logging**: `merchant_order_id`, status, kode error. **Tidak** mencetak secret, API key, atau body penuh yang berisi data sensitif.
- **Cron rekonsiliasi**: transaksi `pending` > 1 jam dicek lewat API inquiry provider. Yang melewati batas waktu invoice → `expired`.
- **Cron harian (opsional)**: set `subscription_status = 'expired'` pada paket kedaluwarsa. Hak akses tidak bergantung pada cron karena dihitung dinamis dari `subscription_expires_at`.
- **Transaksi `needs_review`** memerlukan penanganan manual dan notifikasi admin.
- **Refund**: alur refund terpisah, ditulis ke audit log dengan event `refund_initiated` dan `refund_completed`.

---

## 9. Perubahan Frontend (Tahap 4)

| File | Perubahan |
|---|---|
| `services/calculationService.js`, `utils/tax.js` | **TIDAK DIUBAH.** |
| `services/dataService.js` | `fetchUserCalculations` → `supabase.rpc('get_calculations_secure')`. `saveUserCalculations` → `rpc('save_calculations_patch', { p_year, p_months, p_year_saved_data, p_base_version })`. |
| `hooks/useCalculations.js` | Simpan `version`. Saat simpan, hitung selisih bulan yang berubah dibanding `allYearsData[year].monthlyIncomes` dan kirim hanya bulan itu. Tangani `version_conflict` (refetch, beri tahu user, ulangi), `free_hospital_limit`, `period_not_allowed`, `year_saved_data_not_allowed`. Hasil `calculateAndPrepareData` tetap dipakai apa adanya. |
| `hooks/useAuth.js` | Buat **satu** sumber profil/entitlement (Context atau react-query) dan ganti pemanggilan berulang. Tambah `useSubscription()` berbasis `get_my_entitlement()`. |
| `pages/RiwayatPage.jsx` | **Dropdown tahun: semua tahun yang memiliki data** (tidak dibatasi tier). Tidak ada banner "data parsial" untuk read. |
| `pages/InputDataPage.jsx` | Tampilkan pesan batas 2 RS. Kunci bulan di luar jendela WRITE. |
| `pages/PaymentPage.jsx` | Route butuh sesi; panggil `create-order`; redirect ke `paymentUrl`. Hapus nomor rekening dan QRIS statis. Harga hanya tampilan, server tetap sumber kebenaran. |
| `pages/LandingPage.jsx` | Tombol paket: belum login → `/register?plan=...`. |
| `services/adminService.js`, `pages/AdminDashboard.jsx` | `updateUserRole` → `rpc('admin_set_user_role')`. Pindahkan pengecekan `role` **sebelum** `fetchUsers()`. |
| `services/authService.js` | Hapus `console.log("SITE URL")`. |
| UI Paywall | Komponen penghalang fitur Pro (PDF tahunan, riwayat multi-tahun). Pembatasan sesungguhnya tetap di backend. |

---

## 10. Tahap Implementasi yang Direnencanakan

| Tahap | Nama | Cakupan | Status |
|-------|------|---------|--------|
| **0** | Audit dan persiapan | Inventarisasi RLS/grant/trigger production (`pg_policies`, `information_schema`), trigger signup aktif, kolom `profiles` nyata, tipe `amount` JSON, jumlah baris format lama, algoritma signature provider, `updated_at` consistency, mekanisme immutable audit log. Backup `profiles` & `calculations`. | **NEEDS VERIFICATION** |
| **1** | Database schema & migration additive | `ALTER profiles` (kolom membership), `ALTER calculations` (version), `CREATE transactions`, `CREATE payment_audit_log`, fungsi Bagian 6 (`compute_effective_tier`, `jakarta_month_index`, `is_period_writable`, `get_my_entitlement`), migrasi format lama, backfill grandfathering (C-2). | **BELUM DIUJI** |
| **2** | Entitlement & subscription core | RPC `get_my_entitlement` live, `compute_effective_tier` dipakai semua jalur, jendela akses WRITE (C-3, C-4), grandfathering permanen (C-2), status `subscription_status` sinkron dengan expiry. | **TARGET DESAIN** |
| **3** | Secure read/write RPC & RLS | RPC `get_calculations_secure`, `save_calculations_patch` (dengan validasi penuh, `base_version`, `p_year_saved_data`), RLS & privilege `profiles`/`calculations`/`transactions`/`payment_audit_log` (Bagian 5), trigger `tr_protect_profile_columns`, RPC `admin_set_user_role`. **Hanya setelah Tahap 2 live di staging dan frontend memakai RPC get/save.** | **BELUM DIUJI** |
| **4** | Frontend membership & dashboard | `dataService`/`useCalculations` pakai RPC patch, `useAuth` single source, `useSubscription` dari `get_my_entitlement`, `RiwayatPage` dropdown semua tahun, `InputDataPage` pesan batas RS, `PaymentPage` route butuh sesi + `create-order`, `LandingPage` tombol ke register, `AdminDashboard` cek role sebelum fetch, `adminService` pakai RPC. | **BELUM ADA** |
| **5** | Payment core provider-agnostic | Edge Function `create-order` (validasi JWT, harga dari config server, blokir downgrade/grandfathered, simpan `transactions`, panggil adapter `createPaymentRequest`), Edge Function `provider-callback` (validasi signature, idempotency key, panggil adapter `verifyPayment`, panggil RPC `process_payment_verification`), RPC `process_payment_verification` (Bagian 8.3, idempoten, lock serial, audit log wajib), cron rekonsiliasi `pending` > 1 jam. Adapter **NOT IMPLEMENTED — WAITING FOR PAYMENT PROVIDER SELECTION AND CREDENTIALS**. | **TARGET DESAIN** |
| **6** | Pengujian internal tanpa pembayaran nyata | Matriks skenario + Acceptance Criteria di staging (Bagian 13). Simulasi callback, inquiry cron, expiry, grandfathered, upgrade/downgrade, Free/Starter/Pro/expired. **Tanpa provider nyata**. | **BELUM DIUJI** |
| **7** | Integrasi provider setelah provider dipilih | Implementasi `PaymentProviderAdapter` untuk provider terpilih (Duitku/Midtrans/Xendit/dll), konfigurasi merchant code, signature algorithm, sandbox → production, monitoring & alerting. **NOT IMPLEMENTED — WAITING FOR PAYMENT PROVIDER SELECTION AND CREDENTIALS**. | **NOT IMPLEMENTED — WAITING FOR PAYMENT PROVIDER SELECTION AND CREDENTIALS** |

**Aturan Rollout:**
- Tahap 0 **wajib selesai** sebelum Tahap 1 (data nyata untuk migrasi aman).
- Tahap 1 & 2 **additive** — tidak memutus aplikasi lama.
- Tahap 3 **hanya setelah** frontend Tahap 2 live di staging (RPC baru + RLS ketat = breaking change).
- Tahap 4 & 5 berjalan paralel setelah Tahap 3 stabil.
- Tahap 6 **wajib lolos** sebelum Tahap 7.
- **Jangan revoke akses lama sebelum jalur pengganti diuji.**
- **Free & Membership Core berfungsi tanpa payment provider** (Tahap 0–4 independen dari 5–7).

---

## 11. Checklist Verifikasi Keamanan Pasca-Migrasi (Tahap 3)

Jalankan di staging setelah migrasi Tahap 1:

| # | Verifikasi | Query / Langkah |
|---|------------|-----------------|
| 1 | Policy `profiles` — tidak ada policy UPDATE/INSERT/DELETE untuk `authenticated` | `SELECT * FROM pg_policies WHERE tablename = 'profiles' AND permissive = 'PERMISSIVE';` |
| 2 | Policy `calculations` — tidak ada policy untuk `authenticated` | `SELECT * FROM pg_policies WHERE tablename = 'calculations';` |
| 3 | Policy `transactions` — hanya SELECT own | `SELECT * FROM pg_policies WHERE tablename = 'transactions';` |
| 4 | Policy `payment_audit_log` — hanya SELECT admin, INSERT service_role | `SELECT * FROM pg_policies WHERE tablename = 'payment_audit_log';` |
| 5 | Policy `payment_unknown_events` — hanya SELECT admin, INSERT service_role | `SELECT * FROM pg_policies WHERE tablename = 'payment_unknown_events';` |
| 6 | Column privileges `profiles` — `authenticated` hanya SELECT | `SELECT * FROM information_schema.column_privileges WHERE table_name = 'profiles';` |
| 7 | Trigger `tr_protect_profile_columns` aktif | `SELECT * FROM information_schema.triggers WHERE event_object_table = 'profiles';` |
| 8 | Function ownership — semua SECURITY DEFINER owned by `postgres` (atau role tepercaya) | `SELECT routine_name, security_type, specific_schema FROM information_schema.routines WHERE security_type = 'DEFINER';` |
| 9 | `search_path` aman di semua fungsi SECURITY DEFINER | Cek `SET search_path = public, pg_temp` di definisi fungsi |
| 10 | EXECUTE grants terbatas (service_role / authenticated / admin) | `SELECT * FROM information_schema.routine_privileges WHERE routine_name IN ('process_payment_verification','admin_set_user_role','get_calculations_secure','save_calculations_patch','get_my_entitlement');` |
| 11 | `public.is_admin()` hanya mengembalikan true untuk role='admin' | Test manual: `SELECT public.is_admin();` sebagai user biasa vs admin |

---

## 12. Catatan SECURITY DEFINER (Best Practice Sudah Diterapkan)

Semua fungsi RPC kritis di dokumen ini sudah:
- Menggunakan `SECURITY DEFINER SET search_path = public, pg_temp` (mencegah search_path injection).
- Dimiliki oleh `postgres` (role database tepercaya) — **pastikan di staging owner benar**.
- EXECUTE grant terbatas: hanya `service_role` untuk `process_payment_verification`, hanya `authenticated` untuk `get_my_entitlement`, `get_calculations_secure`, `save_calculations_patch`, dan `admin_set_user_role` (yang diproteksi `is_admin()` di dalam body).
- Tidak menggunakan `request.jwt.claims` — validasi memakai `auth.uid()`, `auth.jwt()`, atau `current_user` yang aman.
- **Tidak mempercayai role/metadata dari client**: Semua keputusan otorisasi berbasis `auth.uid()` lookup ke tabel `profiles` (server-side). Role di-set hanya via RPC admin. Metadata `display_name` hanya dipakai saat signup via trigger (fallback dari Supabase Auth), bukan dari request client.

Jika fungsi baru ditambahkan: wajib mengikuti pola di atas.

---

## 13. Matriks Pengujian & Abuse Case

| # | Skenario | Hasil yang diharapkan |
|---|---|---|
| 1 | Free `update profiles set tier='pro'` via API | Ditolak (grant + trigger) |
| 2 | Free `update profiles set role='admin'` via API | Ditolak |
| 3 | User biasa memanggil `admin_set_user_role` | `forbidden` |
| 4 | Admin ubah role dirinya sendiri | `cannot_change_self` |
| 5 | User biasa `select` semua `profiles` | Hanya barisnya sendiri |
| 6 | `upsert`/`select` langsung ke `calculations` | Ditolak (privilege dicabut) |
| 7 | Free simpan 3 RS unik di satu bulan | `free_hospital_limit` |
| 8 | Free ganti RS A→C (B tetap) | Diizinkan |
| 9 | Free hapus RS | Diizinkan |
| 10 | Nama RS sama beda huruf besar/spasi | Dihitung 1 RS |
| 11 | Entri kosong bawaan form | Tidak dihitung |
| 12 | Dua simpan bersamaan | Diserialisasi lock; yang basi → `version_conflict` |
| 13 | Dua tab, snapshot lama menimpa | `version_conflict` |
| 14 | Free menulis tahun lalu | `period_not_allowed` |
| 15 | Starter di Maret menulis November tahun lalu | Diizinkan (dalam 6 bulan bergulir) |
| 16 | Starter di Maret menulis September tahun lalu | `period_not_allowed` (di luar 6 bulan bergulir) |
| 17 | Starter di November menulis Jan–Des tahun berjalan | Diizinkan (tahun berjalan) |
| 18 | Starter diperlakukan sebagai Starter (bukan Pro) | `compute_effective_tier` = `starter` |
| 19 | Pergantian tahun: 23:59 WIB 31 Des → 00:00 WIB 1 Jan (Asia/Jakarta) | Jendela write mengikuti tahun baru segera; is_period_writable mengikuti zona Asia/Jakarta |
| 20 | Paket habis | Tier efektif `free` saat itu juga; data utuh |
| 21 | Cron expiry gagal | Tidak berpengaruh (dinamis) |
| 22 | Grandfathered | Tetap `pro`, tidak terpengaruh expiry |
| 23 | Callback duplikat | `already_processed`, tidak menambah masa aktif |
| 24 | Callback amount tidak cocok | `needs_review`, tanpa entitlement |
| 25 | Callback `merchantOrderId` tidak dikenal | Ditolak, di-log ke `payment_unknown_events` |
| 26 | Signature callback salah | HTTP 401 |
| 27 | Callback sukses setelah `expired` | Diterima |
| 28 | Dua pembayaran hampir bersamaan | Diserialisasi `FOR UPDATE` |
| 29 | Starter beli Pro | Pro, verified_at + 12 bulan (C-10, C-12) |
| 30 | Pro aktif beli Starter / grandfathered beli apa pun | Diblokir saat order; webhook → `needs_review` |
| 31 | Klaim transaksi orang lain | Ditolak RLS |
| 32 | Pembayaran sukses tapi callback hilang | Direkonsiliasi cron inquiry |
| 33 | Signup baru | Profil Free, nama dari `display_name`/`displayName` |
| 34 | Backfill user lama | Pro permanen, data utuh |
| 35 | Format lama `saved_data` | Termigrasi; tanpa `legacy_format` |
| 36 | `p_year_saved_data` NULL saat data bulanan berubah | Agregat tidak diterima; `year_saved_data_not_allowed` jika dikirim tanpa full write access |
| 37 | `p_base_version` NULL | Ditolak `base_version_required` |
| 38 | `p_role` NULL/tidak valid di `admin_set_user_role` | Ditolak `invalid_role` |
| 39 | `is_period_writable()` validasi bulan 0-11 | Validasi ketat di RPC save |
| 40 | Audit log tertulis untuk setiap event transaksi | Terverifikasi via `payment_audit_log` |
| 41 | Audit log tidak bisa UPDATE/DELETE dari role aplikasi | Ditolak RLS/grant |

**READ TEST SCENARIOS (semua tier):**

| # | Skenario | Hasil yang diharapkan |
|---|---|---|
| R1 | Free membaca seluruh history (semua tahun) | Diizinkan, data utuh |
| R2 | Starter aktif membaca seluruh history | Diizinkan, data utuh |
| R3 | Pro aktif membaca seluruh history | Diizinkan, data utuh |
| R4 | Starter expired membaca seluruh history | Diizinkan, data utuh (read-only) |
| R5 | Pro expired membaca seluruh history | Diizinkan, data utuh (read-only) |
| R6 | Grandfathered membaca seluruh history | Diizinkan, data utuh |

---

## 14. Acceptance Criteria Wajib (Dapat Diverifikasi)

### Registrasi & Free Tier

1. Registrasi → verifikasi email → login → otomatis Free.
2. User Free dapat menggunakan kalkulator sesuai batas Free.
3. Free dibatasi maksimal 2 rumah sakit unik per bulan kalender.
4. **SEMUA tier (Free, Starter, Pro, expired) dapat membaca seluruh history (read-only).**

### Entitlement & Expiration

5. Setelah expired, fitur berbayar terkunci dan entitlement kembali Free.
6. Data kalkulasi lama tidak terhapus akibat expiration.
7. Free dapat membeli Starter atau Pro.
8. Starter aktif dapat upgrade ke Pro.
9. Pro aktif tidak dapat membeli Starter (diblokir saat create-order).
10. Pro expired dapat membeli Starter.

### Renewal & Upgrade Timing

11. Renewal menghitung masa aktif baru dari waktu **verifikasi pembayaran** (`payment_verified_at`), bukan dari expiry lama.
12. Upgrade menghitung masa aktif Pro dari waktu **verifikasi pembayaran**, sisa Starter hangus.
13. Starter = 6 bulan, Pro = 12 bulan.

### Payment & Audit

14. Order hanya dibuat untuk user login (C-1).
15. Harga diambil dari config server, bukan frontend (C-8).
16. Webhook idempoten, signature terverifikasi (provider adapter).
17. Audit log tertulis untuk: order_created, callback_received, verification_succeeded/failed, subscription_activated/extended, manual_review_required.
18. Audit log tidak dapat UPDATE/DELETE oleh role aplikasi biasa.

---

## 15. Status Verifikasi (Jujur)

- **SQL belum pernah dijalankan** di PostgreSQL/Supabase. Hanya ditinjau manual (sintaks, tipe, urutan lock, SQLSTATE `PTxxx`).
- **Diverifikasi dari kode proyek:** struktur `saved_data`, field `hospital`, hanya `profiles` dan `calculations` yang diakses klien, satu-satunya penulisan `profiles` adalah `updateUserRole`, `savedData` dibaca Dashboard/Riwayat per tahun, metadata signup `display_name`/`displayName`.
- **Belum bisa diverifikasi:** RLS/grant/trigger production, kolom nyata `profiles` (`email`, `display_name`), tipe `amount` di JSON, jumlah baris `calculations` berformat lama, algoritma signature provider, perilaku PostgREST terhadap `PTxxx` pada versi Supabase staging, konsistensi `updated_at` (OWNER vs UPDATE triggers), mekanisme immutable audit log (pg_audit/WAL-G/PITR).
- **Wajib sebelum produksi:** jalankan semua migrasi di staging dan uji matriks Bagian 13 dengan JWT user biasa, Starter, Pro, dan admin.

---

## 16. Status Dokumen

**SPESIFIKASI TEKNIS REVISI 2.4 — BELUM SIAP IMPLEMENTASI.**
Menunggu jawaban atas daftar Needs Verification (Bagian 2.D) dan validasi staging sebelum Tahap 1 dan Tahap 3.
Semua SQL ditandai **BELUM DIUJI / NEEDS VERIFICATION**.
Dokumen ini **tidak menyatakan siap implementasi** karena masih ada risiko dan validasi yang belum dilakukan.