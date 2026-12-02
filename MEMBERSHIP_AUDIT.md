# Audit Menyeluruh Sistem Membership & Aplikasi Kalkulator Dokter (Kalter)

Dokumen ini berisi hasil audit komprehensif terhadap proyek React **Kalkulator Dokter Frontend** (`kalkulator-dokter-frontend`) sebelum perubahan sistem membership.

---

## 1. Pemetaan Fitur, Halaman, Komponen, Route, dan Fungsi Utama

### A. Daftar Rute (`src/App.js`)
| Path | Komponen Target | Status Akses Saat Ini | Deskripsi |
| :--- | :--- | :--- | :--- |
| `/` | `LandingPage.jsx` | Publik | Landing page promosi & informasi harga paket. |
| `/login` | `LoginPage.jsx` | Publik | Halaman masuk (sign-in). |
| `/register` | `RegisterPage.jsx` | Publik | Halaman pendaftaran akun baru. |
| `/payment` | `PaymentPage.jsx` | Publik | Simulasi pembayaran (Starter & Pro). |
| `/forgot-password` | `ForgotPasswordPage.jsx` | Publik | Permintaan reset password. |
| `/reset-password` | `ResetPasswordPage.jsx` | Publik | Pembaruan password setelah recovery. |
| `/app` | `Dashboard.jsx` | Terproteksi (Session) | Layout utama dashboard (sidebar & `Outlet`). |
| `/app/dashboard` | `DashboardHome.jsx` | Terproteksi (`/app`) | Ringkasan kurang bayar, grafik batang (`Recharts`), rincian pajak tahunan. |
| `/app/input` | `InputDataPage.jsx` | Terproteksi (`/app`) | Form input penghasilan bruto per RS & Spesialisasi, validasi & simpan multi-tahun. |
| `/app/riwayat` | `RiwayatPage.jsx` | Terproteksi (`/app`) | Tabel riwayat penghasilan, edit histori & ringkasan tahunan. |
| `/app/admin` | `AdminDashboard.jsx` | Terproteksi + Role | Panel admin manajemen pengguna & toggle peran (`user` / `admin`). |

### B. Layanan & Utilitas Utama
* **`authService.js`**: Supabase Auth wrapper (`signIn`, `signUp`, `signOut`, `getSession`, dll).
* **`dataService.js`**: Operasi database tabel `calculations` (`fetchUserCalculations`, `saveUserCalculations`, normalisasi multi-tahun).
* **`adminService.js`**: Operasi manajemen pengguna admin (`fetchUsers`, `updateUserRole`).
* **`calculationService.js` & `utils/tax.js`**: Mesin PPh 21 (norma 50% DPP, progresif 5%-35%, PTKP TK/0 - K/3).

---

## 2. Analisis Autentikasi & Supabase
* **Autentikasi**: Menggunakan Supabase Auth dengan email & password. Hook `useAuth.js` memantau sesi aktif dan mengambil profil dari tabel `profiles`.
* **Penyimpanan Profil & Paket (Fakta vs Analisis)**:
  * *Fakta*: Tabel `profiles` menyimpan data pengguna, dan tabel `calculations` menyimpan data JSON kalkulasi.
  * *Temuan*: Belum ada kolom `tier`, `plan`, atau `subscription_status` di tabel `profiles` atau `calculations`. Halaman pembayaran (`PaymentPage.jsx`) masih berupa simulasi statis (belum terhubung ke payment gateway/webhook).

---

## 3. Fitur Saat Ini & Potensi Pembagian Tier

| Modul / Fitur | Saat Ini (Tanpa Batasan) | Rekomendasi Free Tier | Rekomendasi Pro Tier |
| :--- | :--- | :--- | :--- |
| **Kalkulator PPh 21** | Akses penuh | Tahun berjalan saja | Multi-tahun lengkap |
| **Input Data** | Bebas 12 bulan | Terbatas / Tahun berjalan | Penuh tanpa batas |
| **Dashboard & Grafik** | Grafik interaktif penuh | Grafik dasar | Analisis lanjutan |
| **Riwayat & Laporan** | Edit & lihat semua tahun | Lihat riwayat dasar | Laporan lengkap & export |

---

## 4. Pemeriksaan Keamanan & RLS Supabase
* **Keamanan Akses Data**: Tabel `calculations` menggunakan `user_id` untuk isolasi data antar pengguna.
* **Keterbatasan RLS**: Karena belum ada kolom membership/tier di tabel `profiles`, Supabase RLS belum menegakkan pembatasan fitur berbasis paket. Peran admin (`profile?.role === 'admin'`) saat ini divalidasi di frontend dan harus diperkuat dengan RLS policy di database.

---

## 5. Risiko Teknis Perubahan Membership
1. **Breaking Changes**: Pengguna lama yang sudah menyimpan data multi-tahun berpotensi terkunci jika migrasi data (grandfathering) tidak disiapkan.
2. **Client-Side Bypass**: Pembatasan hanya di frontend sangat mudah di-bypass. Harus didukung oleh Supabase RLS policies dan Edge Functions.
3. **State Desync**: Inkonsistensi antara cache lokal dan status pembayaran di database.

---

## 6. Rencana Perubahan Bertahap (Roadmap)
- [ ] **Tahap 1**: Tambah kolom `tier`, `subscription_status`, dan `subscription_expires_at` di tabel `profiles` Supabase (dengan strategi grandfathering untuk user lama).
- [ ] **Tahap 2**: Integrasi payment gateway (Midtrans/Xendit) dengan webhook Supabase Edge Function untuk update otomatis.
- [ ] **Tahap 3**: Implementasi hook `useSubscription()` dan UI Paywall di frontend.
- [ ] **Tahap 4**: Pengujian end-to-end skenario Free, Starter, dan Pro.
