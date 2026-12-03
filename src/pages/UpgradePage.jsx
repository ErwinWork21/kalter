import React, { useState } from 'react';
import { Crown, Sparkles, ArrowRight, CheckCircle, ArrowLeft } from 'lucide-react';
import { useNavigate, useOutletContext } from 'react-router-dom';
import NavItem from '../components/NavItem';

const UpgradePlanCard = ({ plan, description, price, period, features, isPopular, onClick }) => (
  <div className={`p-8 bg-white rounded-2xl shadow-lg flex flex-col w-full max-w-md ${isPopular ? 'border-4 border-[#C89F74] transform lg:scale-105' : 'border border-gray-200'}`}>
    {isPopular && (
      <span className="bg-[#C89F74] text-white text-xs font-bold px-3 py-1 rounded-full self-center mb-4 -mt-12">
        Paling Populer
      </span>
    )}
    <h4 className="text-2xl font-bold text-center">{plan}</h4>
    <p className="text-center text-gray-500 mt-2 mb-4 h-12">{description}</p>
    <div className="text-center my-4">
      <p className="text-gray-400 line-through">Rp 199.000</p>
      <span className="text-4xl font-extrabold">Rp {price}</span>
      {period && <span className="text-gray-500">{period}</span>}
    </div>
    <ul className="space-y-3 my-6 text-gray-600 flex-grow">
      {features.map((feature, index) => (
        <li key={index} className="flex items-start">
          <CheckCircle className="w-5 h-5 text-green-500 mr-3 mt-0.5 flex-shrink-0" />
          <span>{feature}</span>
        </li>
      ))}
    </ul>
    <button
      onClick={onClick}
      className={`w-full mt-6 py-3 px-4 font-bold rounded-lg transition-colors duration-300 ${isPopular ? 'bg-[#C89F74] text-white hover:bg-[#b98e65]' : 'bg-[#C89F74] text-white hover:bg-[#b98e65]'}`}
    >
      Pilih Paket
    </button>
  </div>
);

export default function UpgradePage() {
  const navigate = useNavigate();
  const { user } = useOutletContext();

  const plans = [
    {
      id: 'starter',
      plan: 'Starter',
      name: 'Starter',
      description: 'Pilihan tepat untuk memulai manajemen pajak yang lebih baik.',
      price: '99rb',
      period: '/ 6 bulan',
      features: [
        'Akses 6 bulan',
        'Input penghasilan unlimited',
        'Akses semua RS',
        'Riwayat full (read-only)',
        'Edit & remove bebas'
      ]
    },
    {
      id: 'pro',
      plan: 'Pro',
      name: 'Pro',
      description: 'Nilai terbaik untuk manajemen pajak komprehensif sepanjang tahun.',
      price: '129rb',
      period: '/ 12 bulan',
      isPopular: true,
      features: [
        'Akses 12 bulan',
        'Semua fitur Starter',
        'Laporan pajak tahunan (PDF)',
        'Konsultasi pajak prioritas',
        'Hemat lebih banyak!'
      ]
    }
  ];

  const planOptions = ['starter', 'pro'];

  const handleSelectPlan = (planOption) => {
    navigate(`/payment?plan=${planOption}`);
  };

  return (
    <div className="min-h-screen bg-[#FDFBF6] font-sans text-[#3e4a4f] py-12 px-6">
      <div className="max-w-4xl mx-auto">
        {/* Header */}
        <div className="text-center mb-12">
          <h1 className="text-3xl font-bold mb-2">Pilih Paket Langganan</h1>
          <p className="text-gray-600">Upgrade pengalaman kalkulator dokter Anda sekarang</p>
        </div>

        <div className="flex flex-col lg:flex-row justify-center items-stretch gap-8">
          {plans.map((plan) => (
            <UpgradePlanCard key={plan.id} {...plan} onClick={() => handleSelectPlan(plan.id)} />
          ))}
        </div>

        {/* Info */}
        <div className="mt-16 bg-white rounded-2xl p-8 shadow-md text-center">
          <h2 className="text-2xl font-bold mb-4">Cara Pembelian</h2>
          <div className="max-w-md mx-auto space-y-4">
            <div className="flex items-start gap-3">
              <span className="flex-shrink-0 w-8 h-8 bg-[#C89F74] text-white rounded-full flex items-center justify-center font-bold">
                1
              </span>
              <p className="text-gray-700">
                Pilih paket (Starter atau Pro) di atas
              </p>
            </div>
            <div className="flex items-start gap-3">
              <span className="flex-shrink-0 w-8 h-8 bg-[#C89F74] text-white rounded-full flex items-center justify-center font-bold">
                2
              </span>
              <p className="text-gray-700">
                Klik tombol “Pilih Paket”
              </p>
            </div>
            <div className="flex items-start gap-3">
              <span className="flex-shrink-0 w-8 h-8 bg-[#C89F74] text-white rounded-full flex items-center justify-center font-bold">
                3
              </span>
              <p className="text-gray-700">
                Lakukan pembayaran melalui transfer bank atau QRIS
              </p>
            </div>
            <div className="flex items-start gap-3">
              <span className="flex-shrink-0 w-8 h-8 bg-[#C89F74] text-white rounded-full flex items-center justify-center font-bold">
                4
              </span>
              <p className="text-gray-700">
                Akun Anda akan otomatis update ke paket yang dipilih
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}