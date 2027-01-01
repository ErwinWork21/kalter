// ========================================
// PAYMENT PROVIDER ENTRY POINT
// ========================================
// Memilih implementasi provider berdasarkan environment variable
// PAYMENT_PROVIDER (mock atau duitku). Digunakan oleh payment-create
// dan duitku-webhook Edge Functions.

import { mockProvider } from './mock-provider.ts';
import { duitkuProvider } from './duitku-provider.ts';
import { PaymentProvider } from './payment-provider.ts';

// ========================================
// KONFIGURASI
// ========================================
export const getProvider = (): PaymentProvider => {
  const providerName = Deno.env.get('PAYMENT_PROVIDER') || 'mock';
  switch (providerName.toLowerCase()) {
    case 'mock':
      return mockProvider;
    case 'duitku':
      // Pastikan pengguna sudah membaca dokumentasi resmi dulu
      // dan daftar akun duitku; JANGAN menambah provider lain
      // tanpa konfirmasi saya.
      return duitkuProvider;
    default:
      console.warn(`Pengenal PAYMENT_PROVIDER '${providerName}', default ke 'mock'`);
      return mockProvider;
  }
};
