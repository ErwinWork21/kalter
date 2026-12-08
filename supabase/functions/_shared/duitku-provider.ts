// ========================================
// DUITKU PAYMENT PROVIDER (STUB)
// ========================================
// STUB KOSONG + TODO
//
// SEBELUM ISI FILE INI:
// 1. Daftar akun Duitku asli (development/sandbox/production).
// 2. Dapatkan kredensial DUITKU_MERCHANT_CODE dan DUITKU_API_KEY.
// 3. BACA dokumentasi resmi Duitku untuk:
//    - Rumus signature request (payment-create)
//    - Rumus signature callback (webhook)
//    - Field callback lengkap (merchantOrderId, amount,resultCode, dll.)
//    - Daftar resultCode yang valid dan arti masing-masing.
//    - Apakah ada endpoint Check Transaction untuk rekonsiliasi.
//
// TODO: Ganti implementasi mock-provider.ts dengan file ini.
// TODO: Set PAYMENT_PROVIDER='duitku' di config.toml.

import { PaymentProvider, PaymentOrder, PaymentResponse, PaymentWebhookPayload } from './payment-provider';

// ISI SETELAH DAFTAR AKUN DUITKU DAN BACA DOKUMENTASI RESMI
export const duitkuProvider: PaymentProvider = {
  name: 'duitku',
  // TODO: implement createPaymentRequest()
  async createPaymentRequest(order: PaymentOrder): Promise<PaymentResponse> {
    throw new Error('[NOT IMPLEMENTED] Daftar akun Duitku dan baca dokumentasi resmi dulu.');
  },
  // TODO: implement verifyWebhookSignature()
  async verifyWebhookSignature(payload: PaymentWebhookPayload): Promise<void> {
    throw new Error('[NOT IMPLEMENTED] Daftar akun Duitku dan baca dokumentasi resmi dulu.');
  },
};
