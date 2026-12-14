import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { KeyRound, Lock, Mail } from 'lucide-react';
import { AuthLayout } from '@/layouts/AuthLayout';
import { GlassButton, GlassInput } from '@/components/ui/GlassPrimitives';
import { authService, extractErrorMessage } from '@/services';

export const ForgotPasswordPage: React.FC = () => {
  const navigate = useNavigate();
  const [step, setStep] = useState<'request' | 'reset'>('request');
  const [email, setEmail] = useState('');
  const [token, setToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [devToken, setDevToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const redirectTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (redirectTimerRef.current) window.clearTimeout(redirectTimerRef.current);
    };
  }, []);

  const handleRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setLoading(true);
    try {
      const res = await authService.forgotPassword(email.trim());
      setMessage(res.message);
      if (res.dev_reset_token) {
        setDevToken(res.dev_reset_token);
        setToken(res.dev_reset_token);
      }
      setStep('reset');
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters long.');
      return;
    }
    setLoading(true);
    try {
      const res = await authService.resetPassword(token.trim(), newPassword);
      setMessage(res.message);
      redirectTimerRef.current = window.setTimeout(() => navigate('/login'), 1200);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      title="Password Recovery"
      subtitle="Generate a time-limited recovery token and reset your CodeCraft password."
    >
      {error && (
        <div className="mb-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
          {error}
        </div>
      )}
      {message && (
        <div className="mb-4 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-300">
          <p>{message}</p>
          {devToken && (
            <p className="mt-1.5 font-mono text-[11px] break-all text-cc-cyan">
              Local Dev Token: {devToken}
            </p>
          )}
        </div>
      )}

      {step === 'request' ? (
        <form onSubmit={handleRequest} className="space-y-4">
          <GlassInput
            label="Account Email"
            type="email"
            placeholder="developer@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            icon={<Mail className="w-4 h-4" />}
            required
          />
          <GlassButton type="submit" loading={loading} className="w-full" size="lg">
            Request Recovery Token
          </GlassButton>
        </form>
      ) : (
        <form onSubmit={handleReset} className="space-y-4">
          <GlassInput
            label="Recovery Token"
            type="text"
            placeholder="Paste reset token"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            icon={<KeyRound className="w-4 h-4" />}
            required
          />
          <GlassInput
            label="New Password"
            type="password"
            placeholder="Minimum 8 characters"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            icon={<Lock className="w-4 h-4" />}
            required
          />
          <GlassButton type="submit" loading={loading} className="w-full" size="lg">
            Reset Password
          </GlassButton>
        </form>
      )}

      <p className="text-center text-xs text-cc-text-secondary mt-5">
        Remembered your password?{' '}
        <Link to="/login" className="text-cc-cyan font-medium hover:underline">
          Back to login
        </Link>
      </p>
    </AuthLayout>
  );
};
