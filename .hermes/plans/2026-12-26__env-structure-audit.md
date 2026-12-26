# Kalter Environment Structure Audit & Target Architecture

**Goal:** Audit existing React-based tax calcs stack (React 18 + CRA + Supabase) and establish clean environment division (dev/staging/prod) with matching env keys, config consistency, and deployment strategy.

**Architecture:**
- Frontend: React 18 + CRA (JavaScript/JSX) running locally or on Vercel.
- Backend: Supabase (managed DB + Auth + RLS) and Supabase Edge Functions (stub/mock).
- Deployment: Vercel (web), Supabase CLI (backend).

---

## 1. Environment Variables Audit & Consistency
- **Frontend Code Expects:**
  - `process.env.REACT_APP_SUPABASE_URL`
  - `process.env.REACT_APP_SUPABASE_ANON_KEY`
  - `process.env.REACT_APP_SITE_URL` (with fallback to `window.location.origin`)
- **Action Taken:**
  - Standardized `.env.production` and `.env.development` to use `REACT_APP_SUPABASE_ANON_KEY` instead of `REACT_APP_SUPABASE_PUBLISHABLE_KEY`.
  - Updated `.env.example` to match the correct key names.

---

## 2. Pemisahan Environment (Dev, Staging, Prod)
- **Development:**
  - Local Supabase (`supabase start`) on ports 54321/54322.
  - `.env.development` configured with local credentials.
- **Staging:**
  - Separate Staging Supabase Project (created in Supabase Dashboard).
  - Preview deployments on Vercel linked to staging env variables.
- **Production:**
  - Production Supabase Project.
  - Main deployment on Vercel linked to production env variables.
  - **Rule:** Do NOT execute migrations or destructive changes on Production without manual verification.

---

## 3. Local Preparation vs Dashboard Actions

### A. Yang Bisa Disiapkan Secara Lokal (Sudah Selesai / Siap Dijalankan)
1. Struktur file `.env.example`, `.env.development`, dan `.env.production`.
2. Supabase local configuration (`supabase/config.jsonc`).
3. Skrip build & test (`npm run build`, `npm run test`).
4. Git ignore setting (`.gitignore` ignores all `.env*`).

### B. Langkah yang Memerlukan Akses Dashboard (Supabase & Vercel)
1. **Supabase Dashboard:**
   - Buat project terpisah untuk **Staging** (selain project local & production).
   - Dapatkan `SUPABASE_URL` dan `ANON_KEY` masing-masing untuk Staging dan Production.
   - Set Auth Redirect URLs di Supabase Auth Settings sesuai URL aplikasi (misalnya domain Vercel staging & prod).
2. **Vercel Dashboard:**
   - Hubungkan repository GitHub Kalter ke Vercel.
   - Tambahkan Environment Variables (`REACT_APP_SUPABASE_URL`, `REACT_APP_SUPABASE_ANON_KEY`) di Vercel project settings (pisahkan antara Preview/Staging environment dan Production environment).

---

## 4. Alur Migrasi & Deployment Bertahap
1. **Local Test:** Pastikan `npm run build` dan `npm run test` sukses dengan env development.
2. **Staging Deploy:** Push ke branch staging/preview, verifikasi integrasi Supabase Staging.
3. **Production Deploy:** Promosikan ke branch `main`/production setelah staging terverifikasi stabil.
