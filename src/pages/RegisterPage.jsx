import React, { useState, useEffect } from 'react';
import { Stethoscope, Home, Loader2, Crown, Sparkles } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { authService } from '../services/authService';

const AuthFormContainer = ({ title, children, goHome, showPlanBadge }) => (
    <div className="min-h-screen bg-[#FDFBF6] font-sans">
        <header className="bg-white/90 backdrop-blur-md shadow-sm sticky top-0 z-50">
            <nav className="container mx-auto px-6 py-4 flex justify-between items-center">
                <div className="flex items-center cursor-pointer" onClick={goHome}>
                    <img src="/assets/kalter-logo-full.png" alt="Kalkulator Dokter" className="w-auto h-12 object-contain mix-blend-multiply" />
                </div>
                <button onClick={goHome} className="flex items-center px-4 py-2 bg-gray-100 text-[#3e4a4f] font-semibold rounded-lg shadow-sm hover:bg-gray-200 transition-colors duration-300 text-sm">
                    <Home className="w-4 h-4 mr-2" /> Beranda
                </button>
            </nav>
        </header>
        <div className="flex items-center justify-center p-4 pt-16">
            <div className="w-full max-w-md">
                <div className="bg-[#E0E7E1] p-6 sm:p-8 rounded-2xl shadow-lg">
                    {showPlanBadge && (
                        <div className="mb-4 p-3 bg-amber-50 border border-amber-200 rounded-lg flex items-center gap-2">
                            <Sparkles className="w-5 h-5 text-amber-600" />
                            <span className="text-sm font-semibold text-amber-800">
                                Mendaftar untuk paket <strong>{showPlanBadge}</strong> (Flow A)
                            </span>
                        </div>
                    )}
                    <div className="flex justify-center items-center mb-4">
                        <h1 className="ml-3 text-2xl font-bold text-[#3e4a4f]">{title}</h1>
                    </div>
                    {children}
                </div>
            </div>
        </div>
    </div>
);

export default function RegisterPage() {
    const [searchParams] = useSearchParams();
    const urlPlan = searchParams.get('plan'); // 'starter' or 'pro' from Flow A
    const pendingPlan = sessionStorage.getItem('pending_plan') || urlPlan;
    
    const [displayName, setDisplayName] = useState('');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const navigate = useNavigate();

    const handleSubmit = async (e) => {
        e.preventDefault();
        setError('');
        setLoading(true);
        const { error } = await authService.signUp(email, password, displayName);
        if (error) { setError(error.message); setLoading(false); return; }
        // Clear pending plan after successful registration
        if (pendingPlan) {
            sessionStorage.setItem('pending_plan', pendingPlan); // Keep for after verification
        }
        // Redirect to verify email page
        navigate('/verify-email');
    };

    const handleKeyDown = (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            e.currentTarget.form?.requestSubmit();
        }
    };

    return (
        <AuthFormContainer 
            title="Buat Akun" 
            goHome={() => navigate('/')} 
            showPlanBadge={pendingPlan?.charAt(0).toUpperCase() + pendingPlan?.slice(1)}
        >
            <form onSubmit={handleSubmit}>
                {error && <p className="text-red-500 text-center text-sm mb-4">{error}</p>}
                <div className="mb-4">
                    <label className="block text-gray-700 text-sm font-bold mb-2">Nama Lengkap</label>
                    <input onKeyDown={handleKeyDown} type="text" value={displayName} onChange={e => setDisplayName(e.target.value)} required className="w-full p-3 bg-white border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#C89F74]" />
                </div>
                <div className="mb-4">
                    <label className="block text-gray-700 text-sm font-bold mb-2">Email</label>
                    <input onKeyDown={handleKeyDown} type="email" value={email} onChange={e => setEmail(e.target.value)} required className="w-full p-3 bg-white border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#C89F74]" />
                </div>
                <div className="mb-6">
                    <label className="block text-gray-700 text-sm font-bold mb-2">Password</label>
                    <input onKeyDown={handleKeyDown} type="password" value={password} onChange={e => setPassword(e.target.value)} required className="w-full p-3 bg-white border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#C89F74]" />
                </div>
                <button type="submit" disabled={loading} className="w-full bg-[#C89F74] hover:bg-[#b98e65] disabled:bg-[#b98e65] disabled:cursor-not-allowed text-white font-bold py-3 px-4 rounded-lg transition-colors flex items-center justify-center">
                    {loading ? (
                        <>
                            <Loader2 className="w-5 h-5 mr-2 animate-spin" />
                            Memproses...
                        </>
                    ) : (
                        'Register'
                    )}
                </button>
                <p className="text-center text-gray-600 text-sm mt-6">
                    Sudah punya akun? <button type="button" onClick={() => navigate('/login')} className="font-bold text-[#C89F74] hover:text-[#b98e65]">Login di sini</button>
                </p>
            </form>
        </AuthFormContainer>
    );
}
