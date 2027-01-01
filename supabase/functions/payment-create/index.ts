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
    const amount = planPrices[planCode];

    // 4. Generate merchantOrderId unik
    const merchantOrderId = `KLT-${planCode.toUpperCase()}-${user.id.slice(0, 8)}-${Date.now()}`;

    // 5. Simpan transaksi ke database (status pending)
    const { error: insertError } = await supabase.from('transactions').insert({
      user_id: user.id,
      merchant_order_id: merchantOrderId,
      plan_code: planCode,
      amount,
      normal_price: amount,
      promo_price: amount,
      status: 'pending',
      metadata: {
        return_url: returnUrl,
        created_by: 'payment-create',
      },
    });

    if (insertError) {
      console.error('[payment-create] Insert transaction failed:', insertError);
      return new Response(JSON.stringify({ error: 'Failed to create transaction record' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // 6. Panggil payment provider
    const provider = getProvider();

    const paymentOrder = {
      userId: user.id,
      merchantOrderId,
      planCode,
      amount,
      description: `Upgrade ke ${planCode === 'starter' ? 'Starter (6 bln)' : 'Pro (12 bln)'}`,
    };

    const paymentResponse = await provider.createPaymentRequest(paymentOrder);

    // 7. Update transaksi dengan providerOrderId
    await supabase
      .from('transactions')
      .update({ provider_order_id: paymentResponse.providerOrderId })
      .eq('merchant_order_id', merchantOrderId);

    // 8. Return payment URL ke frontend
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