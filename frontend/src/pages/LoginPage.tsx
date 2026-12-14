import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Lock, Mail } from 'lucide-react';
import { AuthLayout } from '@/layouts/AuthLayout';
import { GlassButton, GlassInput } from '@/components/ui/GlassPrimitives';
import { useAuth } from '@/context/AuthContext';
import { extractErrorMessage, warmUpBackend } from '@/services';

export const LoginPage: React.FC = () => {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [loading, setLoading] = useState(false);
  const [wakingNotice, setWakingNotice] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const from = (location.state as { from?: { pathname?: string } })?.from?.pathname || '/dashboard';

  useEffect(() => {
    warmUpBackend();
    const onWaking = (evt: Event) => {
      const detail = (evt as CustomEvent<{ waking?: boolean }>).detail;
      setWakingNotice(Boolean(detail?.waking));
    };
    window.addEventListener('codecraft:backend-waking', onWaking);
    return () => window.removeEventListener('codecraft:backend-waking', onWaking);
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!email.trim() || !password) {
      setError('Please enter both email and password.');
      return;
    }
    setLoading(true);
    try {
      await login(email.trim(), password, rememberMe);
      navigate(from, { replace: true });
    } catch (err) {
      setError(extractErrorMessage(err, 'Unable to log in. Check your credentials.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      title="Welcome back"
      subtitle="Sign in to explore repositories with your AI coding mentor."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {wakingNotice && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
            Waking up the backend server from sleep (first request may take 20–45 seconds)...
          </div>
        )}
        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
            {error}
          </div>
        )}

        <GlassInput
          label="Email Address"
          type="email"
          placeholder="developer@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          icon={<Mail className="w-4 h-4" />}
          autoComplete="email"
          required
        />

        <GlassInput
          label="Password"
          type={showPassword ? 'text' : 'password'}
          placeholder="Enter your password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          icon={<Lock className="w-4 h-4" />}
          autoComplete="current-password"
          required
          rightSlot={
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              className="text-cc-muted hover:text-cc-text p-1"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          }
        />

        <div className="flex items-center justify-between text-xs">
          <label className="inline-flex items-center gap-2 text-cc-text-secondary cursor-pointer">
            <input
              type="checkbox"
              checked={rememberMe}
              onChange={(e) => setRememberMe(e.target.checked)}
              className="rounded border-white/20 bg-transparent accent-cc-cyan"
            />
            Remember me
          </label>
          <Link to="/forgot-password" className="text-cc-cyan hover:underline">
            Forgot password?
          </Link>
        </div>

        <GlassButton type="submit" loading={loading} className="w-full" size="lg">
          Sign In to CodeCraft
        </GlassButton>

        <p className="text-center text-xs text-cc-text-secondary pt-2">
          New to CodeCraft?{' '}
          <Link to="/signup" className="text-cc-cyan font-medium hover:underline">
            Create an account
          </Link>
        </p>
      </form>
    </AuthLayout>
  );
};
