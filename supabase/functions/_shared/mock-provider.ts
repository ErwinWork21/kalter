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

async function computeHmacSha256(message: string): Promise<string> {
  const encoder = new TextEncoder();
  const keyData = encoder.encode(MOCK_WEBHOOK_SECRET);
  const messageData = encoder.encode(message);

  const key = await crypto.subtle.importKey(
    'raw',
    keyData,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );

  const signatureBytes = await crypto.subtle.sign('HMAC', key, messageData);
  return Array.from(new Uint8Array(signatureBytes))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

export const mockProvider: PaymentProvider = {
  name: 'mock',

  async createPaymentRequest(order: PaymentOrder): Promise<PaymentResponse> {
    const rawBaseUrl = Deno.env.get('MOCK_PAYMENT_BASE_URL') || order.baseUrl || 'http://localhost:3000';
    const baseUrl = rawBaseUrl.replace(/\/+$/, '');
    const signature = await computeHmacSha256(`${order.merchantOrderId}:${order.amount}`);
    const paymentUrl = `${baseUrl}/pay?merchantOrderId=${encodeURIComponent(order.merchantOrderId)}&plan=${encodeURIComponent(order.planCode)}&amount=${order.amount}&signature=${encodeURIComponent(signature)}`;

    return {
      paymentUrl,
      merchantOrderId: order.merchantOrderId,
      providerOrderId: `MOCK-${order.merchantOrderId}`,
    };
  },

  async verifyWebhookSignature(payload: PaymentWebhookPayload): Promise<void> {
    if (!payload.signature) {
      throw new Error('Mock signature missing');
    }

    const expectedOrderSig = await computeHmacSha256(`${payload.merchantOrderId}:${payload.amount}`);
    if (payload.signature === expectedOrderSig) {
      return;
    }

    // Legacy fallback: HMAC-SHA256 over JSON payload without signature
    const { signature, ...payloadWithoutSig } = payload;
    const expectedPayloadSig = await computeHmacSha256(JSON.stringify(payloadWithoutSig));

    if (payload.signature !== expectedPayloadSig) {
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
