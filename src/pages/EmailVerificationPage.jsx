import React, { useState, useEffect } from 'react';
import { Mail, Loader2, AlertCircle, CheckCircle, ArrowLeft } from 'lucide-react';
import { useNavigate, Link } from 'react-router-dom';
import { authService } from '../services/authService';

const AuthFormContainer = ({ title, children, goHome }) => (
    <div className="min-h-screen bg-[#FDFBF6] font-sans">
        <header className="bg-white/90 backdrop-blur-md shadow-sm sticky top-0 z-50">
            <nav className="container mx-auto px-6 py-4 flex justify-between items-center">
                <div className="flex items-center cursor-pointer" onClick={goHome}>
                    <img src="/assets/kalter-logo-full.png" alt="Kalkulator Dokter" className="w-auto h-12 object-contain mix-blend-multiply" />
                </div>
                <button onClick={goHome} className="flex items-center px-4 py-2 bg-gray-100 text-[#3e4a4f] font-semibold rounded-lg shadow-sm hover:bg-gray-200 transition-colors duration-300 text-sm">
                    <ArrowLeft className="w-4 h-4 mr-2" /> Kembali
                </button>
            </nav>
        </header>
        <div className="flex items-center justify-center p-4 pt-16">
            <div className="w-full max-w-md">
                <div className="bg-[#E0E7E1] p-6 sm:p-8 rounded-2xl shadow-lg">
                    <div className="flex justify-center items-center mb-4">
                        <h1 className="ml-3 text-2xl font-bold text-[#3e4a4f]">{title}</h1>
                    </div>
                    {children}
                </div>
            </div>
        </div>
    </div>
);

export default function EmailVerificationPage() {
    const [email, setEmail] = useState('');
    const [status, setStatus] = useState('checking'); // checking, sent, verified, error
    const [loading, setLoading] = useState(true);
    const [resendLoading, setResendLoading] = useState(false);
    const [error, setError] = useState('');
    const navigate = useNavigate();

    // Get email from session storage or URL params
    useEffect(() => {
        const savedEmail = sessionStorage.getItem('pending_verification_email');
        const urlParams = new URLSearchParams(window.location.search);
        const emailParam = urlParams.get('email');
        
        if (emailParam) {
            setEmail(emailParam);
            sessionStorage.setItem('pending_verification_email', emailParam);
        } else if (savedEmail) {
            setEmail(savedEmail);
        }
        
        // Check if email is already verified by trying to get session
        checkVerificationStatus();
    }, []);

    const checkVerificationStatus = async () => {
        if (!email) {
            setStatus('error');
            setError('Email tidak ditemukan. Silakan registrasi ulang.');
            setLoading(false);
            return;
        }

        try {
            // Try to sign in to check if email is verified
            // This will fail if email not verified (depending on Supabase config)
            const { data, error } = await authService.signIn(email, ''); // dummy password
            
            if (!error && data.session) {
                // Email verified and can sign in
                setStatus('verified');
                sessionStorage.removeItem('pending_verification_email');
            } else {
                // Email not verified yet
                setStatus('sent');
            }
        } catch (e) {
            // Expected if email not verified
            setStatus('sent');
        } finally {
            setLoading(false);
        }
    };

    const handleResend = async () => {
        if (!email) return;
        setResendLoading(true);
        setError('');
        
        try {
            const { error } = await authService.resendVerification(email);
            if (error) {
                setError(error.message);
            } else {
                alert('Email verifikasi telah dikirim ulang!');
            }
        } catch (e) {
            setError('Gagal mengirim ulang email verifikasi.');
        } finally {
            setResendLoading(false);
        }
    };

    if (loading) {
        return (
            <AuthFormContainer title="Verifikasi Email" goHome={() => navigate('/')}>
                <div className="text-center py-8">
                    <Loader2 className="w-8 h-8 mx-auto animate-spin text-[#C89F74]" />
                    <p className="mt-4 text-gray-600">Memeriksa status verifikasi...</p>
                </div>
            </AuthFormContainer>
        );
    }

    if (status === 'verified') {
        return (
            <AuthFormContainer title="Verifikasi Berhasil" goHome={() => navigate('/')}>
                <div className="text-center py-8">
                    <CheckCircle className="w-16 h-16 mx-auto text-green-500" />
                    <h2 className="mt-4 text-xl font-bold text-[#3e4a4f]">Email Terverifikasi!</h2>
                    <p className="mt-2 text-gray-600">Akun Anda sudah siap digunakan.</p>
                    <button
                        onClick={() => navigate('/login')}
                        className="mt-6 w-full bg-[#C89F74] hover:bg-[#b98e65] text-white font-bold py-3 px-4 rounded-lg transition-colors"
                    >
                        Login Sekarang
                    </button>
                </div>
            </AuthFormContainer>
        );
    }

    return (
        <AuthFormContainer title="Verifikasi Email" goHome={() => navigate('/')}>
            <div className="text-center mb-6">
                <Mail className="w-16 h-16 mx-auto text-[#C89F74]" />
                <h2 className="mt-4 text-xl font-bold text-[#3e4a4f]">Periksa Email Anda</h2>
                <p className="mt-2 text-gray-600">
                    Kami telah mengirim tautan verifikasi ke <strong>{email}</strong>
                </p>
                <p className="mt-2 text-sm text-gray-500">
                    Klik tautan di email untuk memverifikasi akun Anda.
                </p>
            </div>

            {error && (
                <p className="text-red-500 text-center text-sm mb-4 flex items-center justify-center">
                    <AlertCircle className="w-4 h-4 mr-1" />
                    {error}
                </p>
            )}

            <div className="space-y-4">
                <button
                    onClick={handleResend}
                    disabled={resendLoading}
                    className="w-full bg-[#C89F74] hover:bg-[#b98e65] disabled:bg-[#b98e65] disabled:cursor-not-allowed text-white font-bold py-3 px-4 rounded-lg transition-colors flex items-center justify-center"
                >
                    {resendLoading ? (
                        <>
                            <Loader2 className="w-5 h-5 mr-2 animate-spin" />
                            Mengirim ulang...
                        </>
                    ) : (
                        'Kirim Ulang Email Verifikasi'
                    )}
                </button>

                <button
                    onClick={() => {
                        sessionStorage.removeItem('pending_verification_email');
                        navigate('/register');
                    }}
                    className="w-full bg-gray-100 hover:bg-gray-200 text-[#3e4a4f] font-bold py-3 px-4 rounded-lg transition-colors"
                >
                    Ganti Email / Registrasi Ulang
                </button>

                <button
                    onClick={() => navigate('/login')}
                    className="w-full text-[#C89F74] hover:text-[#b98e65] font-bold py-3 px-4"
                >
                    Sudah Verifikasi? Login di sini
                </button>
            </div>
        </AuthFormContainer>
    );
}