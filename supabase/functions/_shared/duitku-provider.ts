// ========================================
// DUITKU PAYMENT PROVIDER (IMPLEMENTASI LENGKAP)
// ========================================
// Berbasis dokumentasi resmi Duitku:
// - Sandbox: https://api-sandbox.duitku.com
// - Production: https://api-prod.duitku.com
// - Signature Request: SHA256(merchantCode + timestamp + requestParam + apiKey)
// - Webhook Verify: HMAC-SHA256(merchantCode + amount + merchantOrderId, apiKey)
// - Legacy Webhook: MD5(merchantCode + amount + merchantOrderId + apiKey)
//
// ENV VARS YANG DIBUTUHKAN (set di Supabase Dashboard → Edge Functions → Secrets):
// - DUITKU_MERCHANT_CODE
// - DUITKU_API_KEY
// - DUITKU_BASE_URL (optional, default: sandbox)
// - DUITKU_CALLBACK_URL (optional, default: ${SUPABASE_URL}/functions/v1/duitku-webhook)

import { PaymentProvider, PaymentOrder, PaymentResponse, PaymentWebhookPayload } from './payment-provider.ts';

// ========================================
// KONFIGURASI
// ========================================
const DUITKU_MERCHANT_CODE = Deno.env.get('DUITKU_MERCHANT_CODE');
const DUITKU_API_KEY = Deno.env.get('DUITKU_API_KEY');
const DUITKU_BASE_URL = Deno.env.get('DUITKU_BASE_URL') || 'https://api-sandbox.duitku.com';
const DUITKU_CALLBACK_URL = Deno.env.get('DUITKU_CALLBACK_URL');

if (!DUITKU_MERCHANT_CODE || !DUITKU_API_KEY) {
  console.warn('[Duitku] Missing DUITKU_MERCHANT_CODE or DUITKU_API_KEY - provider will throw on use');
}

// ========================================
// UTILITAS SIGNATURE
// ========================================

// Generate SHA256 signature untuk payment-create request
async function generateRequestSignature(requestParam: string, timestamp: string): Promise<string> {
  if (!DUITKU_API_KEY) throw new Error('DUITKU_API_KEY not configured');
  const text = `${DUITKU_MERCHANT_CODE}${timestamp}${requestParam}${DUITKU_API_KEY}`;
  const encoder = new TextEncoder();
  const data = encoder.encode(text);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

// Verify webhook signature (HMAC-SHA256 + fallback MD5 legacy)
async function verifyWebhookSignatureInternal(
  merchantCode: string,
  amount: string,
  merchantOrderId: string,
  receivedSignature: string
): Promise<boolean> {
  if (!DUITKU_API_KEY) return false;

  // 1. Coba HMAC-SHA256 (official)
  const hmacText = `${merchantCode}${amount}${merchantOrderId}`;
  const encoder = new TextEncoder();
  const keyData = encoder.encode(DUITKU_API_KEY);
  const messageData = encoder.encode(hmacText);

  const key = await crypto.subtle.importKey(
    'raw',
    keyData,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );

  const signatureBytes = await crypto.subtle.sign('HMAC', key, messageData);
  const hmacSignature = Array.from(new Uint8Array(signatureBytes))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');

  if (hmacSignature === receivedSignature) return true;

  // 2. Fallback: MD5 legacy (merchantCode + amount + merchantOrderId + apiKey)
  const md5Text = `${merchantCode}${amount}${merchantOrderId}${DUITKU_API_KEY}`;
  const md5Data = encoder.encode(md5Text);
  const md5Buffer = await crypto.subtle.digest('MD5', md5Data);
  const md5Signature = Array.from(new Uint8Array(md5Buffer))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');

  return md5Signature === receivedSignature;
}

// ========================================
// IMPLEMENTASI PROVIDER
// ========================================

export const duitkuProvider: PaymentProvider = {
  name: 'duitku',

  async createPaymentRequest(order: PaymentOrder): Promise<PaymentResponse> {
    if (!DUITKU_MERCHANT_CODE || !DUITKU_API_KEY) {
      throw new Error('[Duitku] Merchant code or API key not configured');
    }

    // Build request body
    const timestamp = Date.now().toString(); // milliseconds Jakarta time
    const requestBody = {
      merchantCode: DUITKU_MERCHANT_CODE,
      amount: order.amount.toString(),
      merchantOrderId: order.merchantOrderId,
      productDetail: order.description || `Upgrade ke ${order.planCode}`,
      additionalParam: '',
      paymentMethod: '', // kosong = tampilkan semua metode
      merchantUserId: order.userId,
      callbackUrl: DUITKU_CALLBACK_URL,
      returnUrl: DUITKU_CALLBACK_URL, // same as callback for now
      expiryPeriod: 30, // menit
      signature: '', // akan diisi setelah generate
    };

    // Generate signature: SHA256(merchantCode + timestamp + requestParam + apiKey)
    // requestParam = JSON.stringify(requestBody tanpa signature field)
    const { signature: _sig, ...bodyForSig } = requestBody;
    const requestParam = JSON.stringify(bodyForSig);
    const signature = await generateRequestSignature(requestParam, timestamp);

    requestBody.signature = signature;

    // Call Duitku API
    const response = await fetch(`${DUITKU_BASE_URL}/api/merchant/v2/inquiry`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-duitku-merchantcode': DUITKU_MERCHANT_CODE,
        'x-duitku-timestamp': timestamp,
        'x-duitku-signature': signature,
      },
      body: JSON.stringify(requestBody),
    });

    const result = await response.json();

    if (!response.ok || result.responseCode !== '00') {
      const errorMsg = result.responseMessage || `HTTP ${response.status}: ${JSON.stringify(result)}`;
      throw new Error(`[Duitku] Payment create failed: ${errorMsg}`);
    }

    // Result berisi paymentUrl
    return {
      paymentUrl: result.paymentUrl,
      merchantOrderId: order.merchantOrderId,
      providerOrderId: result.reference || result.merchantOrderId,
    };
  },

  async verifyWebhookSignature(payload: PaymentWebhookPayload): Promise<void> {
    if (!DUITKU_MERCHANT_CODE || !DUITKU_API_KEY) {
      throw new Error('[Duitku] Merchant code or API key not configured');
    }

    const { signature, ...restPayload } = payload;
    if (!signature) {
      throw new Error('[Duitku] Webhook signature missing');
    }

    // Verify dengan HMAC-SHA256 + fallback MD5 legacy
    const isValid = await verifyWebhookSignatureInternal(
      DUITKU_MERCHANT_CODE,
      payload.amount.toString(),
      payload.merchantOrderId,
      signature
    );

    if (!isValid) {
      throw new Error('[Duitku] Webhook signature verification failed');
    }

    // Validasi tambahan: amount match
    if (!payload.verificationDetails?.amountMatch) {
      throw new Error('[Duitku] Webhook amount mismatch');
    }
  },
};