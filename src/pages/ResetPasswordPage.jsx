import React, { useState, useEffect, useRef } from 'react';
import { Home, Loader2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { authService } from '../services/authService';
import { supabase } from '../api/supabase';

const AuthFormContainer = ({ title, children, goHome }) => (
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
          <div className="flex justify-center items-center mb-6">
            <h1 className="text-2xl font-bold text-[#3e4a4f]">{title}</h1>
          </div>
          {children}
        </div>
      </div>
    </div>
  </div>
);

export default function ResetPasswordPage() {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [invalidLink, setInvalidLink] = useState(false);
  const navigate = useNavigate();
  const redirectTimeoutRef = useRef(null);

  useEffect(() => {
    let isMounted = true;

    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const searchParams = new URLSearchParams(window.location.search);
    const urlError = hashParams.get('error_description') || hashParams.get('error') || searchParams.get('error_description') || searchParams.get('error');
    const tokenHash = searchParams.get('token_hash');
    const type = searchParams.get('type');
    const code = searchParams.get('code');

    const initRecoverySession = async () => {
      try {
        if (urlError) {
          if (isMounted) {
            setInvalidLink(true);
            setError('Tautan reset password tidak valid atau sudah kedaluwarsa. Silakan minta tautan reset baru.');
          }
          return;
        }

        if (tokenHash && type === 'recovery') {
          const { data, error: otpError } = await supabase.auth.verifyOtp({
            token_hash: tokenHash,
            type: 'recovery',
          });
          if (!isMounted) return;

          if (otpError || !data?.session) {
            setInvalidLink(true);
            setError('Tautan reset password tidak valid atau sudah kedaluwarsa. Silakan minta tautan reset baru.');
            return;
          }

          window.history.replaceState({}, document.title, window.location.pathname);
          return;
        }

        const { data: { session } } = await supabase.auth.getSession();
        if (!isMounted) return;

        if (!session) {
          if (code || hashParams.get('access_token')) {
            setInvalidLink(true);
            setError('Tautan reset password gagal diverifikasi atau sudah kedaluwarsa. Pastikan dibuka di browser yang sama atau minta tautan baru.');
            return;
          }
          navigate('/login', { replace: true });
        }
      } finally {
        if (isMounted) {
          setCheckingSession(false);
        }
      }
    };

    initRecoverySession();

    const { data: listener } = supabase.auth.onAuthStateChange((event, newSession) => {
      if (!isMounted) return;
      if ((event === 'PASSWORD_RECOVERY' || event === 'SIGNED_IN') && newSession) {
        setInvalidLink(false);
        setError('');
        setCheckingSession(false);
      }
    });

    return () => {
      isMounted = false;
      listener.subscription.unsubscribe();
      if (redirectTimeoutRef.current) {
        clearTimeout(redirectTimeoutRef.current);
      }
    };
  }, [navigate]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setMessage('');

    if (password !== confirmPassword) {
      setError('Password tidak cocok');
      return;
    }

    if (password.length < 6) {
      setError('Password minimal 6 karakter');
      return;
    }

    setLoading(true);
    try {
      const { error: updateError } = await authService.updatePassword(password);
      if (updateError) {
        setError(updateError.message);
        return;
      }

      try {
        await authService.signOut();
      } catch (signOutError) {
        console.error('Error signing out after password reset:', signOutError);
      }

      setMessage('Password berhasil diubah! Silakan login menggunakan password baru Anda.');
      redirectTimeoutRef.current = setTimeout(() => {
        navigate('/login', { replace: true });
      }, 1500);
    } catch (err) {
      setError(err?.message || 'Terjadi kesalahan saat menyimpan password baru.');
    } finally {
      setLoading(false);
    }
  };

  const content = checkingSession ? (
    <div className="flex flex-col items-center justify-center py-8 text-gray-600">
      <Loader2 className="w-8 h-8 animate-spin text-[#C89F74] mb-3" />
      <p className="text-sm">Memverifikasi tautan reset password...</p>
    </div>
  ) : invalidLink ? (
    <div className="text-center space-y-4">
      <p className="text-red-500 text-sm bg-red-50 p-3 rounded">{error}</p>
      <button
        type="button"
        onClick={() => navigate('/forgot-password')}
        className="w-full bg-[#C89F74] hover:bg-[#b98e65] text-white font-bold py-3 px-4 rounded-lg transition-colors"
      >
        Minta Tautan Reset Baru
      </button>
      <button
        type="button"
        onClick={() => navigate('/login')}
        className="w-full bg-white hover:bg-gray-100 text-[#3e4a4f] font-semibold py-2.5 px-4 rounded-lg transition-colors text-sm"
      >
        Kembali ke Login
      </button>
    </div>
  ) : (
    <form onSubmit={handleSubmit}>
      {error && <p className="text-red-500 text-center text-sm mb-4 bg-red-50 p-2 rounded">{error}</p>}
      {message && <p className="text-green-600 text-center text-sm mb-4 bg-green-50 p-2 rounded">{message}</p>}

      <div className="mb-4">
        <label className="block text-gray-700 text-sm font-bold mb-2">Password Baru</label>
        <input type="password" value={password} onChange={e => setPassword(e.target.value)} required className="w-full p-3 bg-white border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#C89F74]" />
      </div>

      <div className="mb-6">
        <label className="block text-gray-700 text-sm font-bold mb-2">Konfirmasi Password Baru</label>
        <input type="password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} required className="w-full p-3 bg-white border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#C89F74]" />
      </div>

      <button type="submit" disabled={loading || Boolean(message)} className="w-full bg-[#C89F74] hover:bg-[#b98e65] disabled:bg-[#b98e65] disabled:cursor-not-allowed text-white font-bold py-3 px-4 rounded-lg transition-colors flex items-center justify-center">
        {loading ? (
          <>
            <Loader2 className="w-5 h-5 mr-2 animate-spin" />
            Menyimpan...
          </>
        ) : (
          'Simpan Password Baru'
        )}
      </button>
    </form>
  );

  return <AuthFormContainer title="Atur Ulang Password" goHome={() => navigate('/')}>{content}</AuthFormContainer>;
}