import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Lock, Mail, User } from 'lucide-react';
import { AuthLayout } from '@/layouts/AuthLayout';
import { GlassButton, GlassInput, cn } from '@/components/ui/GlassPrimitives';
import { useAuth } from '@/context/AuthContext';
import { extractErrorMessage, warmUpBackend } from '@/services';

export const SignupPage: React.FC = () => {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [loading, setLoading] = useState(false);
  const [wakingNotice, setWakingNotice] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    warmUpBackend();
    const onWaking = (evt: Event) => {
      const detail = (evt as CustomEvent<{ waking?: boolean }>).detail;
      setWakingNotice(Boolean(detail?.waking));
    };
    window.addEventListener('codecraft:backend-waking', onWaking);
    return () => window.removeEventListener('codecraft:backend-waking', onWaking);
  }, []);

  const strength = useMemo(() => {
    let score = 0;
    if (password.length >= 8) score++;
    if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score++;
    if (/\d/.test(password)) score++;
    if (/[^A-Za-z0-9]/.test(password)) score++;
    const labels = ['Weak', 'Fair', 'Good', 'Strong', 'Very Strong'];
    const colors = ['bg-rose-500', 'bg-orange-400', 'bg-amber-400', 'bg-cyan-400', 'bg-emerald-400'];
    return { score, label: labels[score], color: colors[score] };
  }, [password]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (fullName.trim().length < 2) {
      setError('Full name must be at least 2 characters.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (!acceptedTerms) {
      setError('Please accept the CodeCraft workspace terms to continue.');
      return;
    }

    setLoading(true);
    try {
      await register(fullName.trim(), email.trim(), password);
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(extractErrorMessage(err, 'Registration failed.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      title="Create your CodeCraft account"
      subtitle="Connect GitHub repositories and master codebases with Nemotron 3.5 Super VL 120B & Embed 8B."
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
          label="Full Name"
          type="text"
          placeholder="Alex Rivera"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          icon={<User className="w-4 h-4" />}
          required
        />

        <GlassInput
          label="Email Address"
          type="email"
          placeholder="developer@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          icon={<Mail className="w-4 h-4" />}
          required
        />

        <div>
          <GlassInput
            label="Password"
            type={showPassword ? 'text' : 'password'}
            placeholder="Minimum 8 characters"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            icon={<Lock className="w-4 h-4" />}
            required
            rightSlot={
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="text-cc-muted hover:text-cc-text p-1"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            }
          />
          {password && (
            <div className="mt-2">
              <div className="flex gap-1.5 h-1.5">
                {[0, 1, 2, 3].map((idx) => (
                  <div
                    key={idx}
                    className={cn(
                      'flex-1 rounded-full transition-colors',
                      idx < strength.score ? strength.color : 'bg-white/10'
                    )}
                  />
                ))}
              </div>
              <p className="text-[11px] text-cc-text-secondary mt-1">
                Strength: <span className="font-medium text-cc-text">{strength.label}</span>
              </p>
            </div>
          )}
        </div>

        <GlassInput
          label="Confirm Password"
          type={showPassword ? 'text' : 'password'}
          placeholder="Re-enter password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          icon={<Lock className="w-4 h-4" />}
          required
        />

        <label className="flex items-start gap-2.5 text-xs text-cc-text-secondary cursor-pointer">
          <input
            type="checkbox"
            checked={acceptedTerms}
            onChange={(e) => setAcceptedTerms(e.target.checked)}
            className="mt-0.5 rounded border-white/20 accent-cc-cyan"
          />
          <span>
            I agree to use CodeCraft responsibly with authorized public repositories and local analysis.
          </span>
        </label>

        <GlassButton type="submit" loading={loading} className="w-full" size="lg">
          Create Account
        </GlassButton>

        <p className="text-center text-xs text-cc-text-secondary pt-2">
          Already have an account?{' '}
          <Link to="/login" className="text-cc-cyan font-medium hover:underline">
            Sign in
          </Link>
        </p>
      </form>
    </AuthLayout>
  );
};
