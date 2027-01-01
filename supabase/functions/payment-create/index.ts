// ========================================
// EDGE FUNCTION: payment-create
// ========================================
// Tujuan: Membuat payment request ke Duitku, menyimpan transaksi ke database.
// Dipanggil oleh frontend saat user klik "Upgrade" di UpgradePage.
//
// Request body:
// {
//   planCode: 'starter' | 'pro',
//   returnUrl?: string // optional override
// }
//
// Response:
// {
//   paymentUrl: string,
//   merchantOrderId: string,
//   providerOrderId: string
// }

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

  try {
    // 1. Auth check
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Missing authorization header' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return new Response(JSON.stringify({ error: 'Invalid or expired token' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // 2. Parse request
    const body = await req.json();
    const { planCode, returnUrl } = body;

    if (!planCode || !['starter', 'pro'].includes(planCode)) {
      return new Response(JSON.stringify({ error: 'Invalid planCode (must be starter or pro)' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // 3. Hitung harga berdasarkan plan (server-side authority)
    const planPrices: Record<string, number> = {
      starter: 99000, // 99.000 IDR / 6 bulan
      pro: 199000,    // 199.000 IDR / 12 bulan
    };
    const normalPrices: Record<string, number> = {
      starter: 199000,
      pro: 299000,
    };
    const amount = planPrices[planCode];
    const normalPrice = normalPrices[planCode];
    const durationMonths = planCode === 'starter' ? 6 : 12;

    // 4. Generate merchantOrderId unik
    const merchantOrderId = `KLT-${planCode.toUpperCase()}-${user.id.slice(0, 8)}-${Date.now()}`;

    // 5. Panggil payment provider sebelum INSERT agar provider, provider_order_id, dan payment_url lengkap
    const provider = getProvider();
    const requestOrigin = req.headers.get('origin') || '';

    const paymentOrder = {
      userId: user.id,
      merchantOrderId,
      planCode,
      amount,
      description: `Upgrade ke ${planCode === 'starter' ? 'Starter (6 bln)' : 'Pro (12 bln)'}`,
      baseUrl: requestOrigin || undefined,
    };

    const paymentResponse = await provider.createPaymentRequest(paymentOrder);

    // 6. Simpan transaksi ke database (status pending)
    const { error: insertError } = await supabase.from('transactions').insert({
      user_id: user.id,
      merchant_order_id: merchantOrderId,
      provider_order_id: paymentResponse.providerOrderId,
      provider: provider.name,
      plan_code: planCode,
      amount,
      normal_price: normalPrice,
      promo_price: amount,
      duration_months: durationMonths,
      payment_url: paymentResponse.paymentUrl,
      status: 'pending',
      metadata: {
        return_url: returnUrl,
        created_by: 'payment-create',
      },
    });

    if (insertError) {
      console.error('[payment-create] Insert transaction failed:', insertError);
      return new Response(JSON.stringify({ error: 'Failed to create transaction record', details: insertError.message }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // 7. Return payment URL ke frontend
    return new Response(
      JSON.stringify({
        paymentUrl: paymentResponse.paymentUrl,
        merchantOrderId: paymentResponse.merchantOrderId,
        providerOrderId: paymentResponse.providerOrderId,
      }),
      {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  } catch (error) {
    console.error('[payment-create] Error:', error);
    return new Response(
      JSON.stringify({ error: error instanceof Error ? error.message : 'Internal server error' }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  }
});