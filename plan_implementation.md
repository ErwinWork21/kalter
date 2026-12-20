# MEMBERSHIP IMPLEMENTATION PLAN (REVISED 2.6 — FINAL LOCKED RULES)
## Kalkulator Dokter - Flow & Schema Focus

**Source of Truth:** MEMBERSHIP_DESIGN.md (Revisi 2.6)  
**Date:** 2025-02-06  
**Mode:** Caveman Mode (Direct, Minimal tokens, No fluff)

---

## 1. TUJUAN UTAMA
Fokus utama saat ini adalah **Database Schema & User Flow (Flow A & Flow B)** dengan aturan tier baru yang dikunci:
- **Free Tier:** Maksimal **3 kali input penghasilan total**, pilihan RS dibatasi maksimal **2 RS** dari master list, history tetap bisa dibaca penuh (read-only), CRUD (edit/remove) aktif.
- **Starter Tier (6 Bulan):** Input penghasilan **unlimited**, akses **semua RS**, edit & remove bebas.
- **Pro Tier (12 Bulan):** Input penghasilan **unlimited**, akses **semua RS**, eksklusif **download laporan pajak tahunan (PDF)**, **konsultasi pajak prioritas**, dan **message ke konsultan**.
- **Expired State:** Otomatis kembali ke aturan Free (3 input, 2 RS), history tidak hilang (read-only).
- **Tax Formulas:** `calculationService.js` dan `tax.js` **TIDAK DIUBAH** (locked).

---

## 2. DEFINISI FLOW PENGGUNA (FLOW A & FLOW B)

### **Flow A: Langganan Paket dari Landing Page (Direct Subscribe)**
1. User membuka **Landing Page** (`/`).
2. User memilih paket (Starter 6 bulan / Pro 12 bulan) pada bagian Pricing.
3. Klik tombol pilih paket → Dialihkan ke **Payment Page** (`/payment?plan=starter|pro`).
4. User melihat ringkasan pesanan & melakukan simulasi pembayaran (mock payment).
5. Setelah pembayaran terkonfirmasi di backend (via RPC/trigger simulasi), sistem meminta user untuk **Register** / **Daftar Akun**.
6. Sistem mengirim email verifikasi (**Verify Email**).
7. User melakukan verifikasi email.
8. User melakukan **Login** (`/login`).
9. Masuk ke **Dashboard** (`/app`) dengan tier paket langsung aktif (`starter` atau `pro` dengan masa aktif 6/12 bulan dari `verified_at`).

### **Flow B: Coba Free Tier Dulu (Freemium First)**
1. User membuka **Landing Page** (`/`) atau langsung ke halaman Register.
2. User melakukan **Register** (`/register`) akun baru.
3. Sistem membuat baris di `auth.users` & otomatis memicu trigger `handle_new_user` untuk mendaftarkan profil dengan `tier = 'free'`.
4. Sistem mengirim email verifikasi (**Verify Email**).
5. User melakukan verifikasi email.
6. User melakukan **Login** (`/login`).
7. Masuk ke **Dashboard** (`/app`) dengan **Free Tier** aktif (maksimal 3 input total, 2 pilihan RS, read history penuh).
8. Di dalam Dashboard, user melihat bagian *Upgrade/Membership Card*.
9. Jika ingin upgrade, klik tombol *Upgrade* → masuk ke **Payment Page** → simulasi bayar → tier otomatis berubah di database setelah verifikasi backend.

---

## 3. ATURAN AKSES FITUR & TIER (FINAL LOCKED)

| Fitur / Hak Akses | Free Tier | Starter Tier (6 Bulan) | Pro Tier (12 Bulan) | Expired State |
|---|---|---|---|---|
| **Kalkulator PPh 21** | Ya (Penuh) | Ya (Penuh) | Ya (Penuh) | Ya (Penuh) |
| **Read History (Riwayat)** | **Seluruh history (read-only)** | **Seluruh history (read-only)** | **Seluruh history (read-only)** | **Seluruh history (read-only)** |
| **Write Access (Input/Edit)** | Maks. **3 kali input total**, edit & remove didukung | **Unlimited** input, edit & remove bebas | **Unlimited** input, edit & remove bebas | Kembali ke aturan Free (maks 3 input) |
| **Pilihan RS** | Maksimal **2 RS** dari list RS | Akses **semua RS** | Akses **semua RS** | Maksimal **2 RS** dari list RS |
| **Fitur Eksklusif Pro** | Tidak ada | Tidak ada | PDF Pajak Tahunan, Konsultasi Prioritas, Message ke Konsultan | Tidak ada |

---

## 4. RENCANA EKSEKUSI STEP-BY-STEP (DATABASE & FLOW FOCUS)

### **Phase 1: Database Schema & Migrations (Additive)**
- **Task 1.1:** Tambah kolom membership ke tabel `profiles` (`tier`, `subscription_status`, `is_grandfathered`, `subscription_started_at`, `subscription_expires_at`, `updated_at`, `display_name`).
- **Task 1.2:** Buat tabel `transactions` untuk melacak order/pembayaran (provider-agnostic).
- **Task 1.3:** Buat tabel `payment_audit_log` & `payment_unknown_events` (append-only, immutable).
- **Task 1.4:** Update fungsi helper entitlement (`compute_effective_tier`, `get_my_entitlement`) dan validasi input limit (3 input total & max 2 RS untuk Free).
- **Task 1.5:** Implementasi aturan **renewal**: setiap perpanjangan (Starter/Pro) menghitung masa aktif baru dari **`payment_verified_at` + durasi paket** (6/12 bulan), bukan dari `expiry` lama. Tambah notifikasi 7 hari sebelum expired ke user.

### **Phase 2: RLS, Triggers, & Backend Security**
- **Task 2.1:** Implementasi trigger `handle_new_user` (otomatis set `tier = 'free'`).
- **Task 2.2:** Implementasi trigger `protect_profile_columns` (mencegah user mengubah kolom tier/role sendiri via client).
- **Task 2.3:** Amankan tabel `calculations` dengan mencabut akses langsung dan mewajibkan RPC (`get_calculations_secure`, `save_calculations_patch`).
- **Task 2.4:** Implementasi RPC `process_payment_verification` untuk verifikasi backend yang aman dan idempoten.

### **Phase 3: Frontend User Flow (Flow A & Flow B Integration)**
- **Task 3.1:** Sesuaikan `RegisterPage` & `LoginPage` untuk mengarahkan user baru ke Free tier dan membaca state tier via `useAuth` / `get_my_entitlement`.
- **Task 3.2:** Implementasi halaman **Verify Email**.
- **Task 3.3:** Sesuaikan `LandingPage` & `PaymentPage` untuk mendukung **Flow A** (Landing → Payment → Register → Verify → Login → Dashboard Pro/Starter).
- **Task 3.4:** Sesuaikan `Dashboard` untuk mendukung **Flow B** (Register → Verify → Login → Dashboard Free → Tombol Upgrade → Payment → Dashboard Paid).
- **Task 3.5:** Pastikan UI Input Data menghandle pembatasan Free (maks 3 input penghasilan, pilihan RS dibatasi max 2 dari master list, fitur CRUD edit/remove aktif).

### **Phase 4: Testing & Validation (Manual Tier Override - No Payment Required)**
- **Task 4.1:** Verifikasi skenario abuse case Free tier (maks 3 input, max 2 RS unik).
- **Task 4.2:** Pengujian fitur **Starter** & **Pro** dilakukan secara manual via database override (update kolom `tier` dan `subscription_expires_at` pada tabel `profiles`), memungkinkan pengujian kalkulator tanpa gateway pembayaran.
- **Task 4.3:** Integrasi payment gateway & webhook ditunda hingga seluruh fitur fungsional diverifikasi benar.

---

**Status Dokumen:** `MEMBERSHIP_DESIGN.md` dan `plan_implementation.md` telah disinkronkan dengan aturan final (Free: 3 input total, max 2 RS; Starter: unlimited, semua RS, 6 bulan; Pro: unlimited, semua RS, PDF laporan pajak + konsultasi prioritas + message konsultan, 12 bulan; Expired: kembali ke Free rules, history utuh).
