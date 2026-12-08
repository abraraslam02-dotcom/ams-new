import React, { useEffect, useState } from 'react';
import {
  Lock,
  User,
  Eye,
  EyeOff,
  LogIn,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
  WifiOff,
  HardDrive,
  ShieldCheck,
  Stethoscope,
  Pill,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { ForgotPasswordModal } from './ForgotPasswordModal';
import { APP_VERSION, CLIENT_BUILD_ID } from '../../utils/appVersion';

export const LoginScreen: React.FC = () => {
  const { login } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [passwordResetSuccess, setPasswordResetSuccess] = useState(false);
  const [serverBuildInfo, setServerBuildInfo] = useState<{ buildId?: string; buildHash?: string } | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator === 'undefined' ? true : navigator.onLine !== false
  );

  useEffect(() => {
    try {
      const savedUser = localStorage.getItem('ams_remembered_username');
      if (savedUser) {
        setUsername(savedUser);
        setRememberMe(true);
      }
    } catch {
      // ignore
    }

    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    let cancelled = false;
    if (typeof navigator === 'undefined' || navigator.onLine !== false) {
      fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (!cancelled && data && typeof data.buildId === 'string') {
            setServerBuildInfo({ buildId: data.buildId, buildHash: data.buildHash });
          }
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanUser = username.trim();
    if (!cleanUser || !password) {
      setError('Please enter both username and password.');
      return;
    }

    try {
      setLoading(true);
      if (rememberMe) {
        try {
          localStorage.setItem('ams_remembered_username', cleanUser);
        } catch {
          // ignore
        }
      } else {
        try {
          localStorage.removeItem('ams_remembered_username');
        } catch {
          // ignore
        }
      }
      await login(cleanUser, password, rememberMe);
    } catch (err: any) {
      const msg =
        err?.message ||
        (err?.code === 'ACCOUNT_DEACTIVATED'
          ? 'Your account is deactivated. Please contact the Super Administrator.'
          : 'Invalid username/email or password.');
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-screen bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950 flex items-center justify-center p-4 sm:p-6 relative overflow-hidden font-sans">
      {/* 3D Glassmorphic Ambient Lighting Orbs */}
      <div className="absolute top-10 left-10 w-[500px] h-[500px] bg-emerald-500/15 rounded-full blur-[120px] pointer-events-none animate-pulse" />
      <div className="absolute bottom-10 right-10 w-[500px] h-[500px] bg-teal-500/15 rounded-full blur-[120px] pointer-events-none" />
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] bg-cyan-600/10 rounded-full blur-[140px] pointer-events-none" />

      {/* Main 3D Glassmorphism Login Container */}
      <div className="w-full max-w-lg bg-slate-900/80 backdrop-blur-2xl rounded-[2.5px] shadow-[0_25px_60px_-15px_rgba(0,0,0,0.7)] border border-slate-700/60 overflow-hidden relative z-10 transition-all duration-300">
        {/* Subtle top lighting sheen */}
        <div className="absolute top-0 inset-x-0 h-[2px] bg-gradient-to-r from-transparent via-emerald-400 to-transparent opacity-80" />

        {/* Brand & Medical Header */}
        <div className="px-8 pt-10 pb-6 text-center relative">
          {/* Medical 3D Floating Icon badge */}
          <div className="relative mx-auto w-20 h-20 rounded-3xl bg-gradient-to-tr from-emerald-600 via-teal-500 to-cyan-500 p-[2px] shadow-2xl shadow-emerald-500/30 mb-5 group hover:scale-105 transition-transform duration-300">
            <div className="w-full h-full bg-slate-900 rounded-[22px] flex items-center justify-center relative overflow-hidden">
              <div className="absolute inset-0 bg-gradient-to-b from-emerald-500/20 to-transparent opacity-50" />
              <Stethoscope className="w-9 h-9 text-emerald-400 drop-shadow-[0_2px_8px_rgba(16,185,129,0.5)]" />
              <Pill className="w-4 h-4 text-cyan-300 absolute bottom-2 right-2 drop-shadow" />
            </div>
          </div>

          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-widest bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 mb-1">
              <ShieldCheck className="w-3 h-3 text-emerald-400" />
              <span>Secure Medical Grade System</span>
            </div>
            <h1 className="text-2xl font-black tracking-tight text-white uppercase drop-shadow-md">
              ABRAR MEDICAL STORE SYSTEM
            </h1>
            <p className="text-xs text-slate-400 font-medium tracking-wide">
              Advanced Pharmacy ERP, POS &amp; Retail Inventory Management
            </p>
          </div>

          <div className="mt-4 flex items-center justify-center">
            {!isOnline ? (
              <span
                data-testid="login-offline-indicator"
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold bg-amber-500/20 text-amber-300 border border-amber-400/40 shadow-inner"
              >
                <WifiOff className="w-3.5 h-3.5 text-amber-400 animate-bounce" />
                <span>OFFLINE MODE • Local Workstation Login Active</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 shadow-inner">
                <HardDrive className="w-3.5 h-3.5 text-emerald-400" />
                <span>Local-First SQLite Database Ready • Offline Capable</span>
              </span>
            )}
          </div>
        </div>

        {/* Login Form Body */}
        <div className="px-8 pb-9 pt-2">
          {!isOnline && (
            <div className="mb-5 p-3.5 rounded-2xl bg-amber-950/40 border border-amber-500/30 text-amber-200 text-xs flex items-start gap-2.5 backdrop-blur-md">
              <WifiOff className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="leading-relaxed">
                <span className="font-bold block text-amber-300">Offline Mode Active (No Internet Required)</span>
                Sign in with your cached workstation credentials. All sales, purchases, payments, and inventory updates are securely saved to your local database.
              </div>
            </div>
          )}

          {passwordResetSuccess && (
            <div className="mb-5 p-3.5 rounded-2xl bg-emerald-950/40 border border-emerald-500/30 text-emerald-200 text-xs flex items-center gap-2.5 backdrop-blur-md">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Password reset successfully. Please sign in with your new password.</span>
            </div>
          )}

          {error && (
            <div className="mb-5 p-3.5 rounded-2xl bg-rose-950/50 border border-rose-500/40 text-rose-200 text-xs flex items-start gap-2.5 backdrop-blur-md animate-shake">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <div className="leading-relaxed font-medium">{error}</div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Username or Email */}
            <div className="space-y-1.5">
              <label
                htmlFor="login-username"
                className="block text-xs font-bold text-slate-300 tracking-wide uppercase"
              >
                Username or Email <span className="text-emerald-400">*</span>
              </label>
              <div className="relative group">
                <input
                  id="login-username"
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Enter username or email"
                  required
                  autoComplete="username"
                  className="w-full pl-11 pr-4 py-3 rounded-2xl border border-slate-700 bg-slate-950/60 text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500 transition-all font-medium shadow-inner"
                />
                <div className="absolute left-3.5 top-3 w-6 h-6 rounded-xl bg-slate-800 flex items-center justify-center text-slate-400 group-focus-within:text-emerald-400 group-focus-within:bg-emerald-500/10 transition-colors">
                  <User className="w-3.5 h-3.5" />
                </div>
              </div>
            </div>

            {/* Password */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="login-password"
                  className="block text-xs font-bold text-slate-300 tracking-wide uppercase"
                >
                  Password <span className="text-emerald-400">*</span>
                </label>
                <button
                  type="button"
                  onClick={() => setShowForgotModal(true)}
                  className="text-[11.5px] font-semibold text-emerald-400 hover:text-emerald-300 hover:underline cursor-pointer transition-colors"
                >
                  Forgot Password?
                </button>
              </div>
              <div className="relative group">
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  required
                  autoComplete="current-password"
                  className="w-full pl-11 pr-11 py-3 rounded-2xl border border-slate-700 bg-slate-950/60 text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500 transition-all font-medium shadow-inner"
                />
                <div className="absolute left-3.5 top-3 w-6 h-6 rounded-xl bg-slate-800 flex items-center justify-center text-slate-400 group-focus-within:text-emerald-400 group-focus-within:bg-emerald-500/10 transition-colors">
                  <Lock className="w-3.5 h-3.5" />
                </div>
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3.5 top-3 text-slate-400 hover:text-slate-200 cursor-pointer p-0.5 rounded-lg hover:bg-slate-800 transition-colors"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Remember Me */}
            <div className="flex items-center justify-between pt-1">
              <label className="flex items-center gap-2.5 cursor-pointer select-none group">
                <div className="relative flex items-center">
                  <input
                    id="login-remember-me"
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="w-4 h-4 text-emerald-600 rounded bg-slate-950 border-slate-700 focus:ring-emerald-500 focus:ring-offset-slate-900 cursor-pointer"
                  />
                </div>
                <span className="text-xs text-slate-300 font-medium group-hover:text-white transition-colors">
                  Remember Me (Stay Signed In)
                </span>
              </label>
            </div>

            {/* 3D Interactive Login Button */}
            <div className="pt-3">
              <button
                id="login-submit-btn"
                type="submit"
                disabled={loading}
                className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-emerald-600 via-teal-600 to-cyan-600 hover:from-emerald-500 hover:via-teal-500 hover:to-cyan-500 text-white font-black text-xs uppercase tracking-wider transition-all transform active:scale-[0.98] shadow-[0_10px_25px_-5px_rgba(16,185,129,0.4)] hover:shadow-[0_15px_30px_-5px_rgba(16,185,129,0.6)] flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-50 border border-emerald-400/30"
              >
                {loading ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <LogIn className="w-4 h-4" />
                )}
                <span>{loading ? 'Authenticating Securely...' : 'Sign In to Dashboard'}</span>
              </button>
            </div>
          </form>

          {/* Footer Version & Build Info */}
          <div className="mt-6 pt-4 border-t border-slate-800/80 flex items-center justify-between text-[11px] text-slate-400 font-mono">
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              v{APP_VERSION}
            </span>
            <span>
              Build: {CLIENT_BUILD_ID}
              {serverBuildInfo?.buildHash ? ` (${serverBuildInfo.buildHash})` : ''}
            </span>
          </div>
        </div>
      </div>

      {/* Forgot Password Modal */}
      <ForgotPasswordModal
        isOpen={showForgotModal}
        onClose={() => setShowForgotModal(false)}
        initialUsername={username}
        onSuccess={() => {
          setPasswordResetSuccess(true);
          setPassword('');
        }}
      />
    </div>
  );
};
