import React from 'react';
import { Routes, Route, Navigate, useNavigate } from 'react-router-dom';
import LandingPage from './pages/LandingPage';
import LoginPage from './pages/LoginPage';
import RegisterPage from './pages/RegisterPage';
import EmailVerificationPage from './pages/EmailVerificationPage';
import ForgotPasswordPage from './pages/ForgotPasswordPage';
import ResetPasswordPage from './pages/ResetPasswordPage';
import Dashboard from './pages/Dashboard';
import DashboardHome from './pages/DashboardHome';
import InputDataPage from './pages/InputDataPage';
import RiwayatPage from './pages/RiwayatPage';
import AdminDashboard from './pages/AdminDashboard';
import PaymentPage from './pages/PaymentPage';
import MockPaymentPage from './pages/MockPaymentPage';
import UpgradePage from './pages/UpgradePage';
import { useSupabaseSession } from './auth/useSupabaseSession';
import { supabase } from './api/supabase';

export default function App() {
    const { session, loading } = useSupabaseSession();
    const navigate = useNavigate();

    React.useEffect(() => {
        const { data: listener } = supabase.auth.onAuthStateChange((event, newSession) => {
            if (event === 'PASSWORD_RECOVERY' && window.location.pathname !== '/reset-password') {
                navigate('/reset-password');
            }
        });
        return () => listener.subscription.unsubscribe();
    }, [navigate]);

    if (loading) return null;
    return (
        <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/verify-email" element={<EmailVerificationPage />} />
            <Route path="/payment" element={<PaymentPage />} />
            <Route path="/pay" element={<MockPaymentPage />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />
            <Route path="/app" element={session ? <Dashboard /> : <Navigate to="/login" replace />}>
                            <Route index element={<Navigate to="/app/dashboard" replace />} />
                            <Route path="dashboard" element={<DashboardHome />} />
                            <Route path="input" element={<InputDataPage />} />
                            <Route path="riwayat" element={<RiwayatPage />} />
                            <Route path="admin" element={<AdminDashboard />} />
                            <Route path="upgrade" element={<UpgradePage />} />
                        </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
    );
}

