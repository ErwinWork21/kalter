import React from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, CreditCard, CheckCircle } from 'lucide-react';

export default function PaymentPage() {
    const [searchParams] = useSearchParams();
    const plan = searchParams.get('plan') || 'starter';
    const navigate = useNavigate();

    const planDetails = {
        starter: { name: 'Starter', price: 'Rp 99.000', period: '6 bulan' },
        pro: { name: 'Pro', price: 'Rp 129.000', period: '12 bulan' }
    };

    const selectedPlan = planDetails[plan.toLowerCase()] || planDetails.starter;

    const handleConfirmPayment = () => {
        // Simpan selected plan ke sessionStorage untuk diproses setelah register
        sessionStorage.setItem('pending_plan', plan.toLowerCase());
        alert("Simulasi pembayaran sukses! Silakan buat akun Anda untuk mengaktifkan paket.");
        navigate(`/register?plan=${plan.toLowerCase()}`);
    };

    return (
        <div className="min-h-screen bg-[#FDFBF6] font-sans text-[#3e4a4f] py-12 px-6">
            <div className="container mx-auto max-w-2xl bg-white rounded-2xl shadow-xl overflow-hidden">
                <div className="bg-[#C89F74] p-6 text-white flex items-center">
                    <button onClick={() => navigate(-1)} className="mr-4 hover:bg-[#b98e65] p-2 rounded-full transition-colors">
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
                            <span className="text-3xl font-extrabold text-[#C89F74]">{selectedPlan.price}</span>
                        </div>
                    </div>

                    <div className="mb-8">
                        <h3 className="text-lg font-bold mb-4 flex items-center">
                            <CreditCard className="mr-2 w-5 h-5 text-[#C89F74]" /> Metode Pembayaran
                        </h3>
                        
                        <div className="space-y-4">
                            <div className="border border-gray-200 rounded-xl p-4">
                                <p className="font-semibold mb-2">Transfer Bank (BCA)</p>
                                <p className="text-xl font-mono tracking-wider bg-gray-100 p-3 rounded text-center mb-2">
                                    8732 1192 334
                                </p>
                                <p className="text-sm text-gray-500 text-center">a.n. PT Kalkulator Dokter Indonesia</p>
                            </div>
                            
                            <div className="border border-gray-200 rounded-xl p-4 text-center">
                                <p className="font-semibold mb-4">Scan QRIS</p>
                                <div className="w-48 h-48 bg-gray-200 mx-auto rounded-lg flex items-center justify-center mb-2 border-2 border-dashed border-gray-400">
                                    <span className="text-gray-500 text-sm">QRIS Image Placeholder</span>
                                </div>
                                <p className="text-sm text-gray-500">Scan menggunakan aplikasi e-wallet atau m-banking Anda.</p>
                            </div>
                        </div>
                    </div>

                    <button 
                        onClick={handleConfirmPayment}
                        className="w-full py-4 bg-[#C89F74] text-white font-bold rounded-xl shadow-md hover:bg-[#b98e65] transition-colors duration-300 flex justify-center items-center text-lg"
                    >
                        <CheckCircle className="mr-2 w-6 h-6" /> Konfirmasi Pembayaran
                    </button>
                </div>
            </div>
        </div>
    );
}
