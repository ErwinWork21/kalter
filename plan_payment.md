# PLAN PAYMENT INTEGRATION (Stage 2)
**Tanggal**: 2026-12-08
**Status**: IN PROGRESS — Adapter Layer + Mock Provider selesai, Edge Functions & config.toml belum dibuat.

---

## RINGKASAN PROGRESS

### ✅ SELESAI (Adapter Layer & Mock Provider)

| File | Fungsi |
|------|--------|
| `supabase/functions/_shared/payment-provider.ts` | Interface `PaymentProvider` + types `PaymentOrder`, `PaymentResponse`, `PaymentWebhookPayload` |
| `supabase/functions/_shared/mock-provider.ts` | Implementasi mock untuk testing tanpa Duitku asli. Signature HMAC-SHA256 dengan `MOCK_WEBHOOK_SECRET`. Helper `generateMockWebhookSignature()` untuk testing manual. |
| `supabase/functions/_shared/duitku-provider.ts` | **STUB KOSONG** — hanya kerangka + TODO eksplisit. JANGAN diisi sebelum akun Duitku + dokumen resmi. |
| `supabase/functions/_shared/index.ts` | Entry point pemilih provider via `PAYMENT_PROVIDER` env var (`mock` \| `duitku`). Default: `mock`. |

---

### ⏳ BELUM DIBUAT (Next Steps)

| File | Keterangan |
|------|------------|
| `supabase/functions/payment-create/index.ts` | Edge Function Deno: verify_jwt=true, ambil user dari JWT, hitung harga server dari `membership_tiers`, generate `merchant_order_id`, INSERT transaksi `pending` via service_role, panggil provider adapter, return `payment_url`. |
| `supabase/functions/duitku-webhook/index.ts` | Edge Function Deno: verify_jwt=false, verifikasi signature via provider adapter, cari transaksi by `merchant_order_id`, cocokkan amount, panggil `process_payment_verification` via service_role, idempotent. |
| `supabase/config.toml` | Satu entri per fungsi, tanpa duplikat. `payment-create: verify_jwt = true`, `duitku-webhook: verify_jwt = false`. |

---

## ARSITEKTUR ADAPTER LAYER

```
payment-create (Edge Function)
    │
    ▼
getProvider() ──────▶ mockProvider (PAYMENT_PROVIDER=mock)
    │                     │
    │                     ├── createPaymentRequest() → payment_url dummy
    │                     └── verifyWebhookSignature() → HMAC-SHA256 (MOCK_WEBHOOK_SECRET)
    │
    └──▶ duitkuProvider (PAYMENT_PROVIDER=duitku) — STUB, BELUM DIIMPLEMENTASIKAN
```

**Cara ganti ke Duitku asli nanti:**
1. Daftar akun Duitku (sandbox/production).
2. Baca dokumentasi resmi Duitku.
3. Isi `duitku-provider.ts` dengan rumus signature request & callback yang BENAR dari dokumen.
4. Tambah secrets di Supabase: `DUITKU_MERCHANT_CODE`, `DUITKU_API_KEY`.
5. Ubah `PAYMENT_PROVIDER=duitku` di config.toml / Supabase Dashboard.
6. Deploy ulang kedua Edge Function.
7. Uji di sandbox Duitku.

---

## TESTING MOCK PROVIDER (Saat Ini)

### 1. Buat transaksi (payment-create)
```bash
curl -X POST 'https://<project-ref>.supabase.co/functions/v1/payment-create' \
  -H 'Authorization: Bearer <user_jwt>' \
  -H 'Content-Type: application/json' \
  -d '{"planCode": "starter"}'
# Response: { "paymentUrl": "https://mock-payment.local/pay?merchantOrderId=...", "merchantOrderId": "..." }
```

### 2. Trigger webhook manual (simulasi Duitku callback)
Gunakan helper `generateMockWebhookSignature()` dari browser console atau script terpisah untuk generate signature, lalu:

```bash
curl -X POST 'https://<project-ref>.supabase.co/functions/v1/duitku-webhook' \
  -H 'Content-Type: application/json' \
  -d '{
    "merchantOrderId": "<dari response payment-create>",
    "providerOrderId": "MOCK-<merchantOrderId>",
    "amount": 150000,
    "currency": "IDR",
    "paidAmount": 150000,
    "paidCurrency": "IDR",
    "paidAt": "2026-12-08T10:00:00Z",
    "reference": "test-ref",
    "verificationDetails": {
      "signatureValid": true,
      "amountMatch": true,
      "statusMatch": true,
      "providerStatus": "PAID"
    },
    "status": "success",
    "provider": "mock",
    "signature": "<signature dari generateMockWebhookSignature>"
  }'
```

### 3. Verifikasi
- Cek tabel `transactions`: status berubah jadi `success`.
- Cek tabel `profiles`: `tier` = `starter`, `subscription_status` = `active`, `subscription_expires_at` = +6 bulan.
- Cek tabel `payment_audit_log`: ada event `subscription_activated`.
- Uji idempotency: kirim webhook yang sama 2× → tidak double-update.

---

## [BELUM TERVERIFIKASI] / [MENUNGGU AKUN DUITKU]

| Item | Status | Catatan |
|------|--------|---------|
| Rumus signature request Duitku | BELUM TERVERIFIKASI | Butuh dokumen resmi |
| Rumus signature callback Duitku | BELUM TERVERIFIKASI | Butuh dokumen resmi |
| Field callback lengkap | BELUM TERVERIFIKASI | Butuh dokumen resmi |
| Daftar resultCode valid | BELUM TERVERIFIKASI | Butuh dokumen resmi |
| Endpoint Check Transaction | BELUM TERVERIFIKASI | Butuh dokumen resmi |
| Harga tier di DB (`membership_tiers`) | BELUM TERVERIFIKASI | Perlu migration terpisah |
| `PAYMENT_PROVIDER` env var di Supabase | BELUM TERVERIFIKASI | Set setelah deploy |
| Secrets `MOCK_WEBHOOK_SECRET` | BELUM TERVERIFIKASI | Set di Supabase Dashboard |
| `duitku-provider.ts` implementasi | BELUM ADA | Tunggu akun + dokumen |

---

## CHECKLIST GO/NO-GO SEBELUM PRODUCTION (Nanti)

- [ ] Akun Duitku sandbox terdaftar & kredensial didapat.
- [ ] Dokumentasi resmi Duitku dibaca & dirangkum ke `DUITKU_SPEC.md` dengan label `[TERVERIFIKASI: URL]`.
- [ ] `duitku-provider.ts` diisi lengkap (signature request, signature callback, mapping field).
- [ ] Secrets `DUITKU_MERCHANT_CODE`, `DUITKU_API_KEY` diset di Supabase Dashboard (bukan di kode).
- [ ] `PAYMENT_PROVIDER=duitku` di config.toml / Dashboard.
- [ ] Uji end-to-end di sandbox Duitku: create payment → bayar di sandbox → webhook terima → DB update.
- [ ] Uji idempotency webhook (kirim 2×).
- [ ] Uji reconciliation via Check Transaction (jika ada).
- [ ] RLS & privileges tetap aman (sudah diverifikasi Stage 1B).
- [ ] Monitoring & alerting untuk webhook gagal.

---

## CATATAN TEKNIS

- **Deno runtime**: gunakan `Deno.env.get()`, BUKAN `process.env`.
- **Service role key**: dipakai di Edge Function untuk INSERT/UPDATE transaksi & memanggil RPC `process_payment_verification`.
- **Idempotency**: `process_payment_verification` sudah handle (cek `v_tx.status = 'success'` → return `'already_processed'`). Webhook tetap harus aman dipanggil berulang.
- **Harga dihitung server**: `membership_tiers` table / helper function, BUKAN dari frontend.
- **Mock provider**: shared secret `MOCK_WEBHOOK_SECRET` di Supabase Secrets. Jangan commit ke repo.
- **config.toml**: SATU entri per fungsi. Tidak ada duplikat seperti laporan Stage 1 lama.

---

## FILE YANG AKAN DIBUAT BERIKUTNYA

1. `supabase/functions/payment-create/index.ts`
2. `supabase/functions/duitku-webhook/index.ts`
3. `supabase/config.toml`
4. Migration terpisah untuk tabel `membership_tiers` (harga tier) — jika belum ada.

---

*File ini dibuat otomatis sebagai catatan progress Stage 2. Update setiap langkah selesai.*