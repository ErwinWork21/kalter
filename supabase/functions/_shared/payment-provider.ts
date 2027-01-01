// ========================================
// PAYMENT PROVIDER INTERFACE
// ========================================
// Tujuan: Menyediakan satu titik integrasi untuk payment providers.
// Saat ini menggunakan mock-provider untuk testing tanpa API asli.
// Nanti ganti ke duitku-provider setelah akun Duitku sungguhan terdaftar.

export interface PaymentProvider {
  /**
   * Membuat request pembayaran (payment-create)
   * - Gunakan harga + tier yang sudah dihitung server.
   * - Mengembalikan payment_url.
   * - Implementasi provider menentukan cara memanggil gateway.
   */
  createPaymentRequest(order: PaymentOrder): Promise<PaymentResponse>;

  /**
   * Memverifikasi signature dari callback webhook
   * - Jika signature valid, return; jika tidak, throw error.
   */
  verifyWebhookSignature(payload: PaymentWebhookPayload): Promise<void>;

  /**
   * Nama provider untuk identifikasi (mock, duitku, dll.)
   */
  readonly name: string;
}

// ========================================
// INTERFACE & TYPES
// ========================================

export interface PaymentOrder {
  userId: string;
  merchantOrderId: string;
  planCode: 'starter' | 'pro'; // plan_code yang ditentukan server
  amount: number;
  // metadata tambahan opsional bisa ditambahkan
  description?: string;
  baseUrl?: string;
}

export interface PaymentResponse {
  paymentUrl: string;
  merchantOrderId: string;
  providerOrderId?: string; // provider bisa menambah ID sendiri
  // dapat dilengkapi dengan data lain jika perlu
}

export interface PaymentWebhookPayload {
  merchantOrderId: string;
  providerOrderId: string;
  amount: number;
  currency: string;
  paidAmount: number;
  paidCurrency: string;
  paidAt: string; // ISO 8601 timestamp
  reference: string;
  verificationDetails: {
    signatureValid: boolean;
    amountMatch: boolean;
    statusMatch: boolean;
    providerStatus?: string; // contoh: PAID, FAILED
  };
  status: 'success' | 'failed' | 'pending' | 'expired' | 'needs_review';
  provider: string; // misal: 'duitku', 'mock'
  reference_original?: string; // reference dari server
  signature?: string; // jika ada
}

export type ProviderName = 'mock' | 'duitku';
