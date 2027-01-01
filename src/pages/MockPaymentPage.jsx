import React, { useState } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, CheckCircle, XCircle, Loader2, ShieldCheck, AlertCircle } from 'lucide-react';
import { supabase } from '../api/supabase';

export default function MockPaymentPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const merchantOrderId = searchParams.get('merchantOrderId') || '';
  const plan = (searchParams.get('plan') || 'starter').toLowerCase();
  const amount = Number(searchParams.get('amount') || 0);
  const signature = searchParams.get('signature') || '';

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [resultStatus, setResultStatus] = useState(null); // 'success' | 'failed'

  const formatPrice = (val) =>
    new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(val || 0);

  const handleSimulate = async (resultCode) => {
    setLoading(true);
    setError(null);

    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        setError('Sesi login tidak ditemukan. Silakan login kembali.');
        return;
      }

      const response = await fetch(`${supabase.supabaseUrl}/functions/v1/duitku-webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`,
          'apikey': supabase.supabaseKey,
        },
        body: JSON.stringify({
          merchantOrderId,
          amount: String(amount),
          resultCode,
          reference: `MOCK-REF-${Date.now()}`,
          signature,
        }),
      });

      if (!response.ok) {
        const text = await response.text();
        throw new Error(text || 'Gagal memproses simulasi webhook');
      }

      if (resultCode === '00') {
        setResultStatus('success');
        setTimeout(() => {
          window.location.assign('/app/dashboard');
        }, 1200);
      } else {
        setResultStatus('failed');
      }
    } catch (err) {
      console.error('Mock payment simulation error:', err);
      setError(err.message || 'Terjadi kesalahan saat simulasi pembayaran.');
    } finally {
      setLoading(false);
    }
  };

  if (!merchantOrderId || !amount) {
    return (
      <div className="min-h-screen bg-[#FDFBF6] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white rounded-2xl shadow-lg p-8 text-center">
          <AlertCircle className="w-12 h-12 text-red-500 mx-auto mb-3" />
          <h1 className="text-xl font-bold text-[#3e4a4f] mb-2">Data Pembayaran Tidak Lengkap</h1>
          <p className="text-sm text-gray-600 mb-6">Parameter order tidak ditemukan di URL.</p>
          <button
            onClick={() => navigate('/app/upgrade')}
            className="w-full py-3 bg-[#C89F74] text-white font-bold rounded-xl hover:bg-[#b98e65] transition-colors"
          >
            Kembali ke Pilih Paket
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FDFBF6] font-sans text-[#3e4a4f] py-12 px-6">
      <div className="container mx-auto max-w-lg bg-white rounded-2xl shadow-xl overflow-hidden">
        <div className="bg-[#C89F74] p-6 text-white flex items-center justify-between">
          <div className="flex items-center">
            <button onClick={() => navigate(-1)} className="mr-3 hover:bg-[#b98e65] p-2 rounded-full transition-colors">
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h1 className="text-xl font-bold">Simulasi Pembayaran (Mock)</h1>
          </div>
          <span className="text-xs font-bold bg-white/20 px-2.5 py-1 rounded-full">TEST MODE</span>
        </div>

        <div className="p-8 space-y-6">
          <div className="bg-gray-50 p-5 rounded-xl border border-gray-200 space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-gray-500">Order ID</span>
              <span className="font-mono font-semibold text-gray-800">{merchantOrderId}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-500">Paket</span>
              <span className="font-bold uppercase">{plan}</span>
            </div>
            <div className="flex justify-between items-baseline border-t border-gray-200 pt-3 mt-2">
              <span className="text-gray-600 font-medium">Total Tagihan</span>
              <span className="text-2xl font-extrabold text-[#C89F74]">{formatPrice(amount)}</span>
            </div>
          </div>

          {error && (
            <div className="p-4 bg-red-50 border border-red-200 rounded-xl flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-red-500 flex-shrink-0 mt-0.5" />
              <p className="text-red-700 text-sm">{error}</p>
            </div>
          )}

          {resultStatus === 'success' ? (
            <div className="p-6 bg-green-50 border border-green-200 rounded-xl text-center space-y-2">
              <CheckCircle className="w-12 h-12 text-green-600 mx-auto" />
              <h2 className="text-lg font-bold text-green-800">Pembayaran Mock Berhasil!</h2>
              <p className="text-sm text-green-700">Membership Anda telah aktif. Mengarahkan ke Dashboard...</p>
            </div>
          ) : resultStatus === 'failed' ? (
            <div className="p-6 bg-red-50 border border-red-200 rounded-xl text-center space-y-3">
              <XCircle className="w-12 h-12 text-red-500 mx-auto" />
              <h2 className="text-lg font-bold text-red-800">Pembayaran Mock Dibatalkan / Gagal</h2>
              <p className="text-sm text-red-700">Status transaksi ditandai gagal. Paket tidak diaktifkan.</p>
              <button
                onClick={() => navigate('/app/dashboard')}
                className="w-full py-2.5 bg-gray-800 text-white font-semibold rounded-lg hover:bg-gray-700 text-sm"
              >
                Kembali ke Dashboard
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-xs text-gray-500 mb-1">
                <ShieldCheck className="w-4 h-4 text-[#C89F74]" />
                <span>Simulasi ini memanggil webhook verifikasi server Supabase.</span>
              </div>

              <button
                onClick={() => handleSimulate('00')}
                disabled={loading}
                className="w-full py-3.5 bg-[#C89F74] hover:bg-[#b98e65] text-white font-bold rounded-xl shadow-md transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : <CheckCircle className="w-5 h-5" />}
                <span>Simulasi Bayar Berhasil</span>
              </button>

              <button
                onClick={() => handleSimulate('02')}
                disabled={loading}
                className="w-full py-3 bg-gray-100 hover:bg-gray-200 text-gray-700 font-semibold rounded-xl transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <XCircle className="w-5 h-5 text-red-500" />
                <span>Simulasi Bayar Gagal</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
