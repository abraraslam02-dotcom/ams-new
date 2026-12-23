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
    <div
      className="min-h-screen w-screen flex items-center justify-center p-4 sm:p-6 relative overflow-hidden font-sans"
      style={{
        background: 'var(--app-canvas)',
        color: 'var(--app-text)',
      }}
    >
      {/* Subtle Architectural Grid & Theme Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            'linear-gradient(to right, var(--app-login-grid) 1px, transparent 1px), linear-gradient(to bottom, var(--app-login-grid) 1px, transparent 1px)',
          backgroundSize: '40px 40px',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -left-24 w-[480px] h-[480px] rounded-full blur-3xl opacity-80"
        style={{
          background: 'radial-gradient(circle, var(--app-login-glow-1), transparent 68%)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 -right-24 w-[480px] h-[480px] rounded-full blur-3xl opacity-80"
        style={{
          background: 'radial-gradient(circle, var(--app-login-glow-2), transparent 68%)',
        }}
      />

      {/* Main Porcelain Login Card */}
      <div
        className="w-full max-w-[440px] rounded-2xl border shadow-[0_20px_50px_-24px_rgba(15,23,42,0.18)] overflow-hidden relative z-10"
        style={{
          background: 'var(--app-surface)',
          borderColor: 'var(--app-border)',
        }}
      >
        {/* Crisp 2px Top Theme Hairline */}
        <div
          className="h-[3px] w-full"
          style={{
            background:
              'linear-gradient(90deg, var(--app-primary) 0%, var(--app-primary-2) 100%)',
          }}
        />

        {/* Brand Header */}
        <div className="px-7 pt-8 pb-5 text-center">
          <div
            className="relative mx-auto w-16 h-16 rounded-2xl border flex items-center justify-center mb-4 shadow-sm"
            style={{
              background: 'var(--app-primary-soft)',
              borderColor: 'var(--app-primary-border)',
              color: 'var(--app-primary)',
            }}
          >
            <Stethoscope className="w-8 h-8" />
            <Pill
              className="w-3.5 h-3.5 absolute bottom-2 right-2"
              style={{ color: 'var(--app-secondary)' }}
            />
          </div>

          <div className="space-y-1">
            <div
              className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.14em] mb-1"
              style={{ color: 'var(--app-primary)' }}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Secure Medical Grade System</span>
            </div>
            <h1
              className="text-xl font-extrabold tracking-tight uppercase"
              style={{ color: 'var(--app-text)' }}
            >
              ABRAR MEDICAL STORE SYSTEM
            </h1>
            <p className="text-xs font-medium" style={{ color: 'var(--app-text-muted)' }}>
              Pharmacy ERP, POS &amp; Retail Inventory Management
            </p>
          </div>

          <div className="mt-4 flex items-center justify-center">
            {!isOnline ? (
              <span
                data-testid="login-offline-indicator"
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200"
              >
                <WifiOff className="w-3.5 h-3.5 text-amber-600" />
                <span>Offline Mode · Local Workstation Login Active</span>
              </span>
            ) : (
              <span
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold border"
                style={{
                  background: 'var(--app-surface-alt)',
                  borderColor: 'var(--app-border)',
                  color: 'var(--app-text-muted)',
                }}
              >
                <HardDrive className="w-3.5 h-3.5" style={{ color: 'var(--app-primary)' }} />
                <span>Local-First Database Ready · Offline Capable</span>
              </span>
            )}
          </div>
        </div>

        {/* Form Body */}
        <div className="px-7 pb-7 pt-1">
          {!isOnline && (
            <div className="mb-4 p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5">
              <WifiOff className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="leading-relaxed">
                <span className="font-bold block">Offline Mode Active (No Internet Required)</span>
                Sign in with your cached workstation credentials. All sales, purchases, payments, and inventory updates are saved locally.
              </div>
            </div>
          )}

          {passwordResetSuccess && (
            <div className="mb-4 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-center gap-2.5 font-medium">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>Password reset successfully. Please sign in with your new password.</span>
            </div>
          )}

          {error && (
            <div className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div className="leading-relaxed font-medium">{error}</div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Username or Email */}
            <div className="space-y-1.5">
              <label
                htmlFor="login-username"
                className="block text-[11px] font-bold tracking-wide uppercase"
                style={{ color: 'var(--app-text-muted)' }}
              >
                Username or Email <span className="text-rose-600">*</span>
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
                  className="w-full pl-11 pr-4 py-2.5 rounded-xl border text-xs font-medium focus:outline-none focus:ring-2 transition-all"
                  style={{
                    background: 'var(--app-surface-alt)',
                    borderColor: 'var(--app-border-strong)',
                    color: 'var(--app-text)',
                  }}
                />
                <div
                  className="absolute left-2.5 top-2 w-6 h-6 rounded-lg flex items-center justify-center"
                  style={{
                    background: 'var(--app-surface)',
                    color: 'var(--app-primary)',
                    border: '1px solid var(--app-border)',
                  }}
                >
                  <User className="w-3.5 h-3.5" />
                </div>
              </div>
            </div>

            {/* Password */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="login-password"
                  className="block text-[11px] font-bold tracking-wide uppercase"
                  style={{ color: 'var(--app-text-muted)' }}
                >
                  Password <span className="text-rose-600">*</span>
                </label>
                <button
                  type="button"
                  onClick={() => setShowForgotModal(true)}
                  className="text-[11.5px] font-semibold hover:underline cursor-pointer"
                  style={{ color: 'var(--app-primary)' }}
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
                  className="w-full pl-11 pr-11 py-2.5 rounded-xl border text-xs font-medium focus:outline-none focus:ring-2 transition-all"
                  style={{
                    background: 'var(--app-surface-alt)',
                    borderColor: 'var(--app-border-strong)',
                    color: 'var(--app-text)',
                  }}
                />
                <div
                  className="absolute left-2.5 top-2 w-6 h-6 rounded-lg flex items-center justify-center"
                  style={{
                    background: 'var(--app-surface)',
                    color: 'var(--app-primary)',
                    border: '1px solid var(--app-border)',
                  }}
                >
                  <Lock className="w-3.5 h-3.5" />
                </div>
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-2.5 p-0.5 rounded-lg hover:bg-black/5 cursor-pointer"
                  style={{ color: 'var(--app-text-subtle)' }}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Remember Me */}
            <div className="flex items-center justify-between pt-0.5">
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  id="login-remember-me"
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="w-4 h-4 rounded cursor-pointer"
                  style={{ accentColor: 'var(--app-primary)' }}
                />
                <span className="text-xs font-medium" style={{ color: 'var(--app-text-muted)' }}>
                  Remember Me (Stay Signed In)
                </span>
              </label>
            </div>

            {/* Primary Submit Button */}
            <div className="pt-2">
              <button
                id="login-submit-btn"
                type="submit"
                disabled={loading}
                style={{
                  background:
                    'linear-gradient(135deg, var(--app-primary) 0%, var(--app-primary-2) 100%)',
                  color: 'var(--app-primary-text)',
                }}
                className="w-full py-3 rounded-xl font-bold text-xs uppercase tracking-wider transition-all active:scale-[0.99] shadow-sm hover:opacity-95 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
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
          <div
            className="mt-6 pt-4 border-t flex items-center justify-between text-[11px] font-mono"
            style={{
              borderColor: 'var(--app-divider)',
              color: 'var(--app-text-subtle)',
            }}
          >
            <span className="flex items-center gap-1.5">
              <span
                className="w-2 h-2 rounded-full"
                style={{ background: 'var(--app-primary)' }}
              />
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
