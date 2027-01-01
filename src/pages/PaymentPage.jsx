import React, { useState, useEffect } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, CreditCard, CheckCircle, Loader2, AlertCircle, ExternalLink } from 'lucide-react';
import { supabase } from '../api/supabase';

export default function PaymentPage() {
    const [searchParams] = useSearchParams();
    const plan = searchParams.get('plan') || 'starter';
    const navigate = useNavigate();
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    const [paymentUrl, setPaymentUrl] = useState(null);

    const planDetails = {
        starter: { name: 'Starter', price: 99000, period: '6 bulan' },
        pro: { name: 'Pro', price: 199000, period: '12 bulan' }
    };

    const selectedPlan = planDetails[plan.toLowerCase()] || planDetails.starter;

    const formatPrice = (amount) => {
        return new Intl.NumberFormat('id-ID', {
            style: 'currency',
            currency: 'IDR',
            minimumFractionDigits: 0,
            maximumFractionDigits: 0
        }).format(amount);
    };

    const handleCreatePayment = async () => {
        setLoading(true);
        setError(null);
        
        try {
            // Get session
            const { data: { session } } = await supabase.auth.getSession();
            if (!session) {
                // Not logged in - save plan and redirect to register
                sessionStorage.setItem('pending_plan', plan.toLowerCase());
                navigate(`/register?plan=${plan.toLowerCase()}`);
                return;
            }

            // Call payment-create edge function
            const response = await fetch(`${supabase.supabaseUrl}/functions/v1/payment-create`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${session.access_token}`,
                    'apikey': supabase.supabaseKey,
                },
                body: JSON.stringify({ planCode: plan.toLowerCase() }),
            });

            const data = await response.json();

            if (!response.ok) {
                throw new Error(data.error || 'Failed to create payment');
            }

            // Store for potential redirect
            sessionStorage.setItem('merchant_order_id', data.merchantOrderId);
            
            // Redirect to payment URL
            if (data.paymentUrl) {
                window.location.href = data.paymentUrl;
            } else {
                throw new Error('No payment URL returned');
            }
        } catch (err) {
            console.error('Payment creation error:', err);
            setError(err.message || 'Terjadi kesalahan saat membuat pembayaran');
        } finally {
            setLoading(false);
        }
    };

    const handleBack = () => {
        navigate(-1);
    };

    return (
        <div className="min-h-screen bg-[#FDFBF6] font-sans text-[#3e4a4f] py-12 px-6">
            <div className="container mx-auto max-w-2xl bg-white rounded-2xl shadow-xl overflow-hidden">
                <div className="bg-[#C89F74] p-6 text-white flex items-center">
                    <button onClick={handleBack} className="mr-4 hover:bg-[#b98e65] p-2 rounded-full transition-colors">
                        <ArrowLeft className="w-6 h-6" />
                    </button>
                    <h1 className="text-2xl font-bold">Pembayaran Paket</h1>
                </div>
               
                <div className="p-8">
                    <div className="mb-8 bg-gray-50 p-6 rounded-xl border border-gray-100">
                        <h2 className="text-lg text-gray-600 mb-2">Ringkasan Pesanan</h2>
                        <div className="flex justify-between items-center border-b border-gray-200 pb-4 mb-4">
                            <span className="font-bold text-xl">Paket {selectedPlan.name}</span>
                            <span className="text-gray-500">{selectedPlan.period}</span>
                        </div>
                        <div className="flex justify-between items-center">
                            <span className="text-gray-600">Total Pembayaran:</span>
                            <span className="text-3xl font-extrabold text-[#C89F74]">{formatPrice(selectedPlan.price)}</span>
                        </div>
                    </div>

                    {error && (
                        <div className="mb-6 p-4 bg-red-50 border border-red-200 rounded-xl flex items-start gap-3">
                            <AlertCircle className="w-5 h-5 text-red-500 flex-shrink-0 mt-0.5" />
                            <p className="text-red-700 text-sm">{error}</p>
                        </div>
                    )}

                    <div className="mb-8">
                        <h3 className="text-lg font-bold mb-4 flex items-center">
                            <CreditCard className="mr-2 w-5 h-5 text-[#C89F74]" /> Metode Pembayaran
                        </h3>
                        
                        <div className="space-y-4">
                            <div className="border border-gray-200 rounded-xl p-4">
                                <p className="font-semibold mb-2">Transfer Bank / E-Wallet / Virtual Account (via Duitku)</p>
                                <p className="text-sm text-gray-500 mb-4">
                                    Anda akan diarahkan ke halaman pembayaran Duitku untuk memilih metode:
                                    transfer bank (BCA, Mandiri, BNI, dll), e-wallet (GoPay, OVO, Dana, ShopeePay), 
                                    virtual account, atau QRIS.
                                </p>
                                <div className="bg-gray-50 p-3 rounded-lg text-center text-sm text-gray-600">
                                    <span className="font-mono tracking-wider">Total: {formatPrice(selectedPlan.price)}</span>
                                </div>
                            </div>
                        </div>
                    </div>

                    <button 
                        onClick={handleCreatePayment}
                        disabled={loading}
                        className="w-full py-4 bg-[#C89F74] text-white font-bold rounded-xl shadow-md hover:bg-[#b98e65] transition-colors duration-300 flex justify-center items-center text-lg disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        {loading ? (
                            <>
                                <Loader2 className="mr-2 w-6 h-6 animate-spin" />
                                Membuat pembayaran...
                            </>
                        ) : (
                            <>
                                <ExternalLink className="mr-2 w-6 h-6" />
                                Lanjut ke Pembayaran
                            </>
                        )}
                    </button>
                    
                    <p className="text-center text-xs text-gray-500 mt-4">
                        Dengan melanjutkan, Anda setuju dengan Syarat & Ketentuan dan Kebijakan Privasi.
                    </p>
                </div>
            </div>
        </div>
    );
}
