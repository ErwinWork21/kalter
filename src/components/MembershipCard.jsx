import React from 'react';
import { AlertCircle, Crown, Clock, ChevronRight, Download, MessageSquare, Shield, Sparkles } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

export default function MembershipCard({ entitlement }) {
    const navigate = useNavigate();
    
    if (!entitlement) return null;
    
    const { effective_tier, plan_tier, status, expires_at, is_grandfathered } = entitlement;
    
    // Determine tier display
    const tierLabels = {
        free: 'Gratis',
        starter: 'Starter (6 Bulan)',
        pro: 'Pro (12 Bulan)'
    };
    
    const tierColors = {
        free: 'bg-gray-100 text-gray-700 border-gray-200',
        starter: 'bg-amber-100 text-amber-800 border-amber-200',
        pro: 'bg-purple-100 text-purple-800 border-purple-200'
    };
    
    const tierIcons = {
        free: null,
        starter: <Crown className="w-4 h-4" />,
        pro: <Crown className="w-4 h-4" />
    };
    
    const tierFeatures = {
        free: [
            'Kalkulator PPh 21 penuh',
            'Riwayat penuh (read-only)',
            'Maksimal 3 input penghasilan total',
            'Maksimal 2 pilihan RS',
            'Edit & remove input aktif'
        ],
        starter: [
            'Semua fitur Free',
            'Input penghasilan unlimited',
            'Akses semua RS',
            'Edit & remove bebas',
            'Masa aktif 6 bulan'
        ],
        pro: [
            'Semua fitur Starter',
            'Download PDF laporan pajak tahunan',
            'Kirim laporan ke email',
            'Konsultasi pajak prioritas',
            'Message ke konsultan',
            'Masa aktif 12 bulan'
        ]
    };
    
    // Check if expiring soon (7 days)
    const isExpiringSoon = expires_at && new Date(expires_at) > new Date() && 
        new Date(expires_at) <= new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    
    const daysRemaining = expires_at ? Math.max(0, Math.ceil((new Date(expires_at) - new Date()) / (1000 * 60 * 60 * 24))) : null;
    
    const handleUpgrade = () => {
        navigate('/payment');
    };
    
    return (
        <div className={`rounded-xl border p-5 transition-all duration-300 ${
            effective_tier === 'free' ? 'border-gray-200 bg-gray-50' :
            effective_tier === 'starter' ? 'border-amber-200 bg-amber-50' :
            'border-purple-200 bg-purple-50'
        }`}>
            {/* Tier Badge */}
            <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                    <span className={`inline-flex items-center px-3 py-1 rounded-full text-sm font-semibold ${tierColors[effective_tier]}`}>
                        {tierIcons[effective_tier] && <span className="mr-1">{tierIcons[effective_tier]}</span>}
                        {tierLabels[effective_tier]}
                        {is_grandfathered && <span className="ml-2 px-2 py-0.5 text-xs bg-purple-200 text-purple-800 rounded">Grandfathered</span>}
                    </span>
                </div>
                
                {/* Expiry / Status */}
                {is_grandfathered ? (
                    <span className="text-sm text-green-600 flex items-center gap-1">
                        <Shield className="w-4 h-4" /> Permanen
                    </span>
                ) : expires_at ? (
                    <div className="text-right">
                        <p className={`text-sm font-medium ${isExpiringSoon ? 'text-red-600' : 'text-gray-600'}`}>
                            {isExpiringSoon ? (
                                <>
                                    <AlertCircle className="w-4 h-4 inline mr-1" />
                                    Berakhir dalam {daysRemaining} hari
                                </>
                            ) : (
                                `Berakhir: ${new Date(expires_at).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}`
                            )}
                        </p>
                        <p className="text-xs text-gray-500">Status: {status === 'active' ? 'Aktif' : status === 'expired' ? 'Kadaluarsa' : 'Tidak Aktif'}</p>
                    </div>
                ) : (
                    <span className="text-sm text-gray-500">Tanpa batas waktu</span>
                )}
            </div>
            
            {/* Features */}
            <div className="mb-4">
                <h4 className="text-sm font-semibold text-gray-700 mb-2">Fitur yang tersedia:</h4>
                <ul className="space-y-1">
                    {tierFeatures[effective_tier].map((feature, idx) => (
                        <li key={idx} className="flex items-center gap-2 text-sm text-gray-600">
                            <span className="w-1.5 h-1.5 rounded-full bg-current" />
                            {feature}
                        </li>
                    ))}
                </ul>
            </div>
            
            {/* Upgrade Button / Expiry Warning */}
            {effective_tier === 'free' && (
                <button
                    onClick={handleUpgrade}
                    className="w-full bg-[#C89F74] hover:bg-[#b98e65] text-white font-bold py-3 px-4 rounded-lg transition-colors flex items-center justify-center gap-2"
                >
                    <Sparkles className="w-5 h-5" />
                    Upgrade ke Starter / Pro
                    <ChevronRight className="w-5 h-5" />
                </button>
            )}
            
            {effective_tier === 'starter' && !is_grandfathered && (
                <button
                    onClick={handleUpgrade}
                    className="w-full bg-purple-600 hover:bg-purple-700 text-white font-bold py-3 px-4 rounded-lg transition-colors flex items-center justify-center gap-2"
                >
                    <Crown className="w-5 h-5" />
                    Upgrade ke Pro (12 Bulan)
                    <ChevronRight className="w-5 h-5" />
                </button>
            )}
            
            {effective_tier === 'pro' && !is_grandfathered && (
                <div className="text-center text-sm text-gray-500">
                    Anda sudah di paket tertinggi. Masa aktif akan diperpanjang otomatis saat pembayaran.
                </div>
            )}
            
            {is_grandfathered && (
                <div className="text-center text-sm text-green-600">
                    <Shield className="w-4 h-4 inline mr-1" />
                    Akun Grandfathered - Akses Pro permanen tanpa pembayaran berulang
                </div>
            )}
            
            {isExpiringSoon && effective_tier !== 'free' && !is_grandfathered && (
                <div className="mt-4 p-3 bg-red-50 border border-red-200 rounded-lg">
                    <div className="flex items-center gap-2 text-red-700">
                        <AlertCircle className="w-5 h-5 flex-shrink-0" />
                        <div>
                            <p className="font-semibold">Langganan akan berakhir dalam {daysRemaining} hari!</p>
                            <p className="text-sm">Perpanjang sekarang untuk mempertahankan akses {effective_tier === 'starter' ? 'Starter' : 'Pro'}.</p>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}