// ========================================
// EDGE FUNCTION: duitku-webhook
// ========================================
// Tujuan: Menerima callback dari Duitku, verify signature,
// dan memanggil RPC process_payment_verification untuk update status.
//
// Flow:
// 1. Terima POST dari Duitku (form-urlencoded atau JSON)
// 2. Extract fields: merchantOrderId, amount, resultCode, reference, signature, dll.
// 3. Verify signature via provider (HMAC-SHA256 + MD5 legacy fallback)
// 4. Panggil RPC process_payment_verification(p_merchant_order_id, p_verification_details)
// 5. Return 200 OK ke Duitku (agar tidak retry)
//
// Catatan: RPC process_payment_verification sudah handle:
// - Upsert payment_audit_log
// - Update transactions status
// - Update profiles subscription_status, tier_expires_at, dll.

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { getProvider } from '../_shared/index.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

serve(async (req) => {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  // Only accept POST
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    // 1. Parse body (Duitku kirim form-urlencoded atau JSON)
    let payload: Record<string, string>;
    const contentType = req.headers.get('content-type') || '';

    if (contentType.includes('application/json')) {
      payload = await req.json();
    } else if (contentType.includes('application/x-www-form-urlencoded')) {
      const formData = await req.formData();
      payload = {};
      for (const [key, value] of formData.entries()) {
        payload[key] = value.toString();
      }
    } else {
      // Fallback: try parse as text
      const text = await req.text();
      try {
        payload = JSON.parse(text);
      } catch {
        const params = new URLSearchParams(text);
        payload = {};
        for (const [key, value] of params.entries()) {
          payload[key] = value;
        }
      }
    }

    console.log('[duitku-webhook] Received payload:', JSON.stringify(payload));

    // 2. Extract required fields
    const merchantOrderId = payload.merchantOrderId || payload.merchant_order_id;
    const amount = payload.amount;
    const resultCode = payload.resultCode || payload.result_code;
    const reference = payload.reference;
    const signature = payload.signature;
    const providerOrderId = payload.providerOrderId || reference;

    if (!merchantOrderId || !amount || !resultCode || !reference) {
      console.error('[duitku-webhook] Missing required fields:', { merchantOrderId, amount, resultCode, reference });
      // Return 200 OK anyway agar Duitku tidak retry (log untuk manual review)
      return new Response('OK', { status: 200, headers: corsHeaders });
    }

    // 3. Build verification details
    const verificationDetails = {
      signatureValid: false,
      amountMatch: false,
      statusMatch: false,
      providerStatus: resultCode,
    };

    // 4. Verify signature via provider
    const provider = getProvider();

    // Prepare webhook payload for verification
    const webhookPayload = {
      merchantOrderId,
      providerOrderId: providerOrderId || merchantOrderId,
      amount: parseFloat(amount),
      currency: 'IDR',
      paidAmount: parseFloat(amount),
      paidCurrency: 'IDR',
      paidAt: new Date().toISOString(),
      reference,
      verificationDetails,
      status: resultCode === '00' ? 'success' : 'failed',
      provider: provider.name,
      reference_original: reference,
      signature,
    };

    try {
      await provider.verifyWebhookSignature(webhookPayload);
      verificationDetails.signatureValid = true;
      console.log('[duitku-webhook] Signature verified successfully');
    } catch (sigError) {
      console.error('[duitku-webhook] Signature verification failed:', sigError);
      verificationDetails.signatureValid = false;
    }

    // 5. Amount match check (bandingkan dengan transaksi di DB)
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey);

    const { data: txn, error: txnError } = await supabaseAdmin
      .from('transactions')
      .select('amount, plan_code')
      .eq('merchant_order_id', merchantOrderId)
      .single();

    if (txnError || !txn) {
      console.error('[duitku-webhook] Transaction not found:', merchantOrderId, txnError);
    } else {
      verificationDetails.amountMatch = Math.abs(txn.amount - parseFloat(amount)) < 0.01;
      if (!verificationDetails.amountMatch) {
        console.warn('[duitku-webhook] Amount mismatch:', { db: txn.amount, webhook: amount });
      }
    }

    // 6. Status match check (resultCode 00 = success)
    verificationDetails.statusMatch = resultCode === '00';

    // 7. Call RPC process_payment_verification (server-side authority)
    const { data: rpcResult, error: rpcError } = await supabaseAdmin.rpc('process_payment_verification', {
      p_merchant_order_id: merchantOrderId,
      p_provider_order_id: providerOrderId || merchantOrderId,
      p_amount: parseFloat(amount),
      p_currency: 'IDR',
      p_paid_amount: parseFloat(amount),
      p_paid_currency: 'IDR',
      p_paid_at: new Date().toISOString(),
      p_reference: reference,
      p_verification_details: verificationDetails,
      p_source: 'duitku-webhook',
      p_status: resultCode === '00' ? 'success' : resultCode === '01' ? 'pending' : 'failed',
      p_provider: provider.name,
    });

    if (rpcError) {
      console.error('[duitku-webhook] RPC error:', rpcError);
      // Still return 200 to Duitku
      return new Response('OK', { status: 200, headers: corsHeaders });
    }

    console.log('[duitku-webhook] RPC result:', rpcResult);

    // 8. Return 200 OK ke Duitku (wajib agar tidak retry)
    return new Response('OK', { status: 200, headers: corsHeaders });
  } catch (error) {
    console.error('[duitku-webhook] Unexpected error:', error);
    // Return 200 OK anyway to prevent Duitku retry loop
    return new Response('OK', { status: 200, headers: corsHeaders });
  }
});