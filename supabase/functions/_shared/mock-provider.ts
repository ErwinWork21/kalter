// ========================================
// MOCK PAYMENT PROVIDER
// ========================================
// Digunakan untuk testing end-to-end tanpa akun Duitku asli.
// Kredensial: shared secret MOCK_WEBHOOK_SECRET di Supabase Secrets.

import { PaymentProvider, PaymentOrder, PaymentResponse, PaymentWebhookPayload } from './payment-provider.ts';

// ========================================
// KONFIGURASI MOCK
// ========================================
const MOCK_WEBHOOK_SECRET = Deno.env.get('MOCK_WEBHOOK_SECRET') || 'mock-secret-change-me';

// ========================================
// IMPLEMENTASI
// ========================================

export const mockProvider: PaymentProvider = {
  name: 'mock',

  async createPaymentRequest(order: PaymentOrder): Promise<PaymentResponse> {
    // Mock: kembalikan URL dummy yang bisa dibuka di browser untuk simulasi
    // Format: https://mock-payment.local/pay?order=...
    const baseUrl = Deno.env.get('MOCK_PAYMENT_BASE_URL') || 'https://mock-payment.local';
    const paymentUrl = `${baseUrl}/pay?merchantOrderId=${encodeURIComponent(order.merchantOrderId)}&plan=${encodeURIComponent(order.planCode)}&amount=${order.amount}`;

    return {
      paymentUrl,
      merchantOrderId: order.merchantOrderId,
      providerOrderId: `MOCK-${order.merchantOrderId}`,
    };
  },

  async verifyWebhookSignature(payload: PaymentWebhookPayload): Promise<void> {
    // Mock signature verification: HMAC-SHA256 sederhana dengan shared secret
    // Payload yang dikirim ke webhook harus menyertakan field `signature`
    // signature = HMAC-SHA256(JSON.stringify(payloadWithoutSignature), MOCK_WEBHOOK_SECRET)

    if (!payload.signature) {
      throw new Error('Mock signature missing');
    }

    // Bangun payload tanpa field signature untuk verifikasi
    const { signature, ...payloadWithoutSig } = payload;
    const expectedPayload = JSON.stringify(payloadWithoutSig);

    // Hitung HMAC-SHA256
    const encoder = new TextEncoder();
    const keyData = encoder.encode(MOCK_WEBHOOK_SECRET);
    const messageData = encoder.encode(expectedPayload);

    const key = await crypto.subtle.importKey(
      'raw',
      keyData,
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign', 'verify']
    );

    const signatureBytes = await crypto.subtle.sign('HMAC', key, messageData);
    const expectedSignature = Array.from(new Uint8Array(signatureBytes))
      .map(b => b.toString(16).padStart(2, '0'))
      .join('');

    if (payload.signature !== expectedSignature) {
      throw new Error('Mock signature mismatch');
    }
  },
};

// ========================================
// HELPER UNTUK TESTING (generate signature)
// ========================================
// Gunakan fungsi ini di console browser / script terpisah untuk membuat
// payload webhook valid yang bisa dikirim via curl ke duitku-webhook.
export async function generateMockWebhookSignature(
  payload: Omit<PaymentWebhookPayload, 'signature'>
): Promise<string> {
  const encoder = new TextEncoder();
  const keyData = encoder.encode(MOCK_WEBHOOK_SECRET);
  const messageData = encoder.encode(JSON.stringify(payload));

  const key = await crypto.subtle.importKey(
    'raw',
    keyData,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const signatureBytes = await crypto.subtle.sign('HMAC', key, messageData);
  return Array.from(new Uint8Array(signatureBytes))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}
