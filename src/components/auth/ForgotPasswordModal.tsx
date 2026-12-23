import React, { useState, useEffect } from 'react';
import {
  KeyRound,
  X,
  Mail,
  ShieldCheck,
  Clock,
  ArrowRight,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';
import { api } from '../../services/api';

interface ForgotPasswordModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  initialUsername?: string;
}

export const ForgotPasswordModal: React.FC<ForgotPasswordModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  initialUsername = '',
}) => {
  const [step, setStep] = useState<'request' | 'verify'>('request');
  const [username, setUsername] = useState(initialUsername);
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [maskedAdminEmail, setMaskedAdminEmail] = useState<string>('');
  const [devCode, setDevCode] = useState<string | null>(null);

  // 10-minute countdown timer for code expiration
  const [secondsRemaining, setSecondsRemaining] = useState<number>(600);

  useEffect(() => {
    if (isOpen) {
      setUsername(initialUsername);
      setStep('request');
      setCode('');
      setNewPassword('');
      setConfirmPassword('');
      setError(null);
      setSuccessMessage(null);
      setDevCode(null);
      setSecondsRemaining(600);
    }
  }, [isOpen, initialUsername]);

  useEffect(() => {
    if (step !== 'verify') return;
    const interval = setInterval(() => {
      setSecondsRemaining((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [step]);

  if (!isOpen) return null;

  const handleRequestCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim()) {
      setError('Please enter your username or email address.');
      return;
    }

    try {
      setLoading(true);
      setError(null);
      const res = await api.forgotPassword(username.trim());

      setMaskedAdminEmail(res.maskedEmail || 'Super Admin Email');
      if (res.code) {
        setDevCode(res.code);
      }
      setSecondsRemaining(600);
      setStep('verify');
    } catch (err: any) {
      setError(err?.message || 'Failed to request password reset code.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!code.trim()) {
      setError('Please enter the 6-digit verification code.');
      return;
    }

    if (newPassword.length < 6) {
      setError('New password must be at least 6 characters long.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setError('New password and confirm password do not match.');
      return;
    }

    try {
      setLoading(true);
      await api.resetPassword({
        username: username.trim(),
        code: code.trim(),
        new_password: newPassword,
      });

      setSuccessMessage('Password reset successfully! You can now log in with your new password.');
      setTimeout(() => {
        onSuccess();
        onClose();
      }, 2000);
    } catch (err: any) {
      setError(err?.message || 'Verification failed. Please check the code with your Super Admin.');
    } finally {
      setLoading(false);
    }
  };

  const formatTime = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200">
      <div
        className="rounded-2xl shadow-2xl border w-full max-w-md overflow-hidden flex flex-col"
        style={{
          background: 'var(--app-surface)',
          borderColor: 'var(--app-border)',
        }}
      >
        {/* Header */}
        <div
          className="px-6 py-4 flex items-center justify-between border-b"
          style={{
            background: 'var(--app-surface-alt)',
            borderColor: 'var(--app-divider)',
            color: 'var(--app-text)',
          }}
        >
          <div className="flex items-center gap-3">
            <div
              className="w-9 h-9 rounded-xl border flex items-center justify-center"
              style={{
                background: 'var(--app-primary-soft)',
                borderColor: 'var(--app-primary-border)',
                color: 'var(--app-primary)',
              }}
            >
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-sm tracking-tight">Password Recovery</h3>
              <p className="text-[11px]" style={{ color: 'var(--app-text-subtle)' }}>
                Super Admin Email Verification System
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-black/5 transition-colors cursor-pointer"
            style={{ color: 'var(--app-text-muted)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Notice Bar */}
        <div
          className="border-b px-5 py-2.5 flex items-start gap-2.5 text-xs"
          style={{
            background: 'var(--app-primary-soft)',
            borderColor: 'var(--app-primary-border)',
            color: 'var(--app-text)',
          }}
        >
          <ShieldCheck
            className="w-4 h-4 shrink-0 mt-0.5"
            style={{ color: 'var(--app-primary)' }}
          />
          <div className="leading-relaxed text-[11.5px]">
            For medical store security, verification codes are dispatched automatically to the registered Super Admin.
          </div>
        </div>

        {/* Content */}
        <div className="p-6 space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div>{error}</div>
            </div>
          )}

          {successMessage && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-start gap-2.5 font-medium">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <div>{successMessage}</div>
            </div>
          )}

          {step === 'request' ? (
            <form onSubmit={handleRequestCode} className="space-y-4">
              <div>
                <label
                  className="block text-xs font-bold mb-1.5"
                  style={{ color: 'var(--app-text)' }}
                >
                  Enter Username or Registered Email <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Enter username or email"
                    required
                    className="w-full px-3.5 py-2.5 rounded-xl border text-xs font-medium focus:outline-none focus:ring-2"
                    style={{
                      background: 'var(--app-surface-alt)',
                      borderColor: 'var(--app-border-strong)',
                      color: 'var(--app-text)',
                    }}
                    autoFocus
                  />
                  <Mail
                    className="w-4 h-4 absolute right-3.5 top-3"
                    style={{ color: 'var(--app-text-subtle)' }}
                  />
                </div>
                <p className="text-[11px] mt-1.5" style={{ color: 'var(--app-text-subtle)' }}>
                  A 6-digit one-time code will be dispatched to the Super Admin's email address.
                </p>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl border text-xs font-semibold hover:bg-[var(--app-surface-hover)] transition-colors cursor-pointer"
                  style={{
                    borderColor: 'var(--app-border)',
                    color: 'var(--app-text-muted)',
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  style={{
                    background:
                      'linear-gradient(135deg, var(--app-primary) 0%, var(--app-primary-2) 100%)',
                    color: 'var(--app-primary-text)',
                  }}
                  className="px-5 py-2 rounded-xl hover:opacity-95 text-xs font-bold transition-opacity flex items-center gap-2 cursor-pointer shadow-sm disabled:opacity-50"
                >
                  {loading && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  <span>Generate Verification Code</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleResetPassword} className="space-y-4">
              <div
                className="p-3 rounded-xl border text-xs space-y-1"
                style={{
                  background: 'var(--app-surface-alt)',
                  borderColor: 'var(--app-border)',
                  color: 'var(--app-text)',
                }}
              >
                <div
                  className="flex items-center justify-between font-semibold text-[11px]"
                  style={{ color: 'var(--app-text-muted)' }}
                >
                  <span>DISPATCHED TO SUPER ADMIN</span>
                  <div
                    className="flex items-center gap-1 font-mono font-bold"
                    style={{ color: 'var(--app-primary)' }}
                  >
                    <Clock className="w-3 h-3" />
                    <span>{formatTime(secondsRemaining)}</span>
                  </div>
                </div>
                <div className="font-bold">{maskedAdminEmail}</div>
                <p className="text-[11px]" style={{ color: 'var(--app-text-subtle)' }}>
                  Please contact your Super Admin to obtain the 6-digit code.
                </p>
              </div>

              {devCode && (
                <div className="p-2.5 bg-amber-50 rounded-lg border border-amber-200 text-[11px] text-amber-800 flex items-center justify-between">
                  <span>Development Verification Code:</span>
                  <span className="font-mono font-bold text-xs bg-amber-200/60 px-2 py-0.5 rounded text-amber-900">
                    {devCode}
                  </span>
                </div>
              )}

              <div>
                <label
                  className="block text-xs font-bold mb-1"
                  style={{ color: 'var(--app-text)' }}
                >
                  6-Digit Verification Code <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="e.g. 123456"
                  required
                  className="w-full px-3.5 py-2.5 rounded-xl border text-center tracking-[0.3em] font-mono text-base font-bold focus:outline-none focus:ring-2"
                  style={{
                    background: 'var(--app-surface-alt)',
                    borderColor: 'var(--app-border-strong)',
                    color: 'var(--app-text)',
                  }}
                  autoFocus
                />
              </div>

              <div>
                <label
                  className="block text-xs font-bold mb-1"
                  style={{ color: 'var(--app-text)' }}
                >
                  New Password <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    required
                    className="w-full px-3.5 py-2.5 rounded-xl border text-xs pr-10 font-medium focus:outline-none focus:ring-2"
                    style={{
                      background: 'var(--app-surface-alt)',
                      borderColor: 'var(--app-border-strong)',
                      color: 'var(--app-text)',
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-2.5 cursor-pointer"
                    style={{ color: 'var(--app-text-subtle)' }}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label
                  className="block text-xs font-bold mb-1"
                  style={{ color: 'var(--app-text)' }}
                >
                  Confirm New Password <span className="text-rose-500">*</span>
                </label>
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter new password"
                  required
                  className="w-full px-3.5 py-2.5 rounded-xl border text-xs font-medium focus:outline-none focus:ring-2"
                  style={{
                    background: 'var(--app-surface-alt)',
                    borderColor: 'var(--app-border-strong)',
                    color: 'var(--app-text)',
                  }}
                />
              </div>

              <div className="pt-2 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setStep('request')}
                  className="text-xs font-medium hover:underline cursor-pointer"
                  style={{ color: 'var(--app-text-muted)' }}
                >
                  ← Resend or change username
                </button>
                <button
                  type="submit"
                  disabled={loading || secondsRemaining === 0}
                  style={{
                    background:
                      'linear-gradient(135deg, var(--app-primary) 0%, var(--app-primary-2) 100%)',
                    color: 'var(--app-primary-text)',
                  }}
                  className="px-5 py-2 rounded-xl hover:opacity-95 text-xs font-bold transition-opacity flex items-center gap-2 cursor-pointer shadow-sm disabled:opacity-50"
                >
                  {loading && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  <span>Save New Password</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
