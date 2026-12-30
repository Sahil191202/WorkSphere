import { Layers } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ThemeToggle } from '../../components/layout/ThemeToggle.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { AlertBanner } from '../../components/ui/Feedback.jsx';
import { Input } from '../../components/ui/FormControls.jsx';
import { apiClient } from '../../lib/apiClient.js';
import { useAuthStore } from '../../stores/authStore.js';

function AuthLayout({ title, subtitle, footer, children }) {
  return (
    <div className="min-h-screen bg-[var(--background)] flex flex-col">
      <div className="flex items-center justify-between px-6 py-4">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-md bg-[var(--primary)] text-white">
            <Layers className="h-4 w-4" />
          </div>
          <span className="text-[14px] font-semibold tracking-tight text-[var(--text-primary)]">
            WorkSphere
          </span>
        </div>
        <ThemeToggle showLabel />
      </div>

      <main className="flex-1 flex items-center justify-center px-4 pb-12">
        <div className="w-full max-w-[380px] rounded-lg border border-[var(--border)] bg-[var(--surface)] p-6 shadow-[var(--shadow-sm)] space-y-5">
          <div className="space-y-1">
            <h1 className="text-[20px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
              {title}
            </h1>
            <p className="text-[13px] text-[var(--text-secondary)]">{subtitle}</p>
          </div>

          {children}

          {footer && (
            <div className="border-t border-[var(--border)] pt-4 text-center text-[12px] text-[var(--text-secondary)]">
              {footer}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

function getSafeRedirect(searchParams) {
  const raw = searchParams.get('redirect');
  if (raw && raw.startsWith('/') && !raw.startsWith('//')) {
    return raw;
  }
  return '/workspaces';
}

export function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const setSession = useAuthStore((s) => s.setSession);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const redirectParam = searchParams.get('redirect');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiClient.post('/auth/login', { email, password });
      setSession({
        user: res.data.data.user,
        accessToken: res.data.data.accessToken,
      });
      navigate(getSafeRedirect(searchParams), { replace: true });
    } catch (err) {
      setError(err.response?.data?.error?.message || 'Unable to sign in');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      title="Sign in"
      subtitle="Enter your credentials to access your workspaces"
      footer={
        <>
          Don&apos;t have an account?{' '}
          <Link
            to={
              redirectParam
                ? `/register?redirect=${encodeURIComponent(redirectParam)}`
                : '/register'
            }
            className="font-medium text-[var(--primary)] hover:underline"
          >
            Create an account
          </Link>
        </>
      }
    >
      {error && <AlertBanner tone="danger" message={error} />}

      <form onSubmit={handleSubmit} className="space-y-3.5">
        <Input
          label="Work email"
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="name@company.com"
        />
        <div className="space-y-1">
          <Input
            label="Password"
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
          />
          <div className="flex justify-end">
            <Link
              to="/forgot-password"
              className="text-[12px] text-[var(--text-muted)] hover:text-[var(--primary)]"
            >
              Forgot password?
            </Link>
          </div>
        </div>
        <Button type="submit" loading={loading} className="w-full">
          Sign in
        </Button>
      </form>
    </AuthLayout>
  );
}

export function RegisterPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const setSession = useAuthStore((s) => s.setSession);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const redirectParam = searchParams.get('redirect');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await apiClient.post('/auth/register', { name, email, password });
      const loginRes = await apiClient.post('/auth/login', { email, password });
      setSession({
        user: loginRes.data.data.user,
        accessToken: loginRes.data.data.accessToken,
      });
      navigate(getSafeRedirect(searchParams), { replace: true });
    } catch (err) {
      setError(err.response?.data?.error?.message || 'Unable to create account');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      title="Create account"
      subtitle="Set up your WorkSphere identity"
      footer={
        <>
          Already have an account?{' '}
          <Link
            to={redirectParam ? `/login?redirect=${encodeURIComponent(redirectParam)}` : '/login'}
            className="font-medium text-[var(--primary)] hover:underline"
          >
            Sign in
          </Link>
        </>
      }
    >
      {error && <AlertBanner tone="danger" message={error} />}

      <form onSubmit={handleSubmit} className="space-y-3.5">
        <Input
          label="Full name"
          type="text"
          required
          minLength={2}
          autoComplete="name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Alice Engineer"
        />
        <Input
          label="Work email"
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="alice@company.com"
        />
        <Input
          label="Password"
          type="password"
          required
          minLength={8}
          autoComplete="new-password"
          hint="Minimum 8 characters"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Create a strong password"
        />
        <Button type="submit" loading={loading} className="w-full">
          Create account
        </Button>
      </form>
    </AuthLayout>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await apiClient.post('/auth/forgot-password', { email });
      setSubmitted(true);
    } catch (err) {
      setError(err.response?.data?.error?.message || 'Request failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      title="Reset password"
      subtitle="We will send recovery instructions if the account exists"
      footer={
        <Link to="/login" className="font-medium text-[var(--primary)] hover:underline">
          Back to sign in
        </Link>
      }
    >
      {submitted ? (
        <AlertBanner
          tone="success"
          message="If an account with that email exists, password reset instructions have been queued."
        />
      ) : (
        <form onSubmit={handleSubmit} className="space-y-3.5">
          {error && <AlertBanner tone="danger" message={error} />}
          <Input
            label="Work email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@company.com"
          />
          <Button type="submit" loading={loading} className="w-full">
            Send reset instructions
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
