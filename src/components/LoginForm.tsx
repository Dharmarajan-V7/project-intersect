'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ShieldCheck, Smartphone, Lock, AlertCircle } from 'lucide-react';

interface LoginFormProps {
  initialError?: string;
}

export function LoginForm({ initialError }: LoginFormProps) {
  const router = useRouter();
  const [mode, setMode] = useState<'bdm' | 'manager'>('bdm');
  const [bdmCode, setBdmCode] = useState('');
  const [pin, setPin] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(initialError ?? null);
  const [loading, setLoading] = useState(false);

  async function handleBdmSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/bdm-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bdmCode: bdmCode.trim().toUpperCase(), pin }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Sign in failed');
        setLoading(false);
        return;
      }
      router.push(data.redirectTo ?? '/bdm');
      router.refresh();
    } catch {
      setError('Network error. Please try again.');
      setLoading(false);
    }
  }

  async function handleManagerSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/manager-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Sign in failed');
        setLoading(false);
        return;
      }
      router.push(data.redirectTo ?? '/manager');
      router.refresh();
    } catch {
      setError('Network error. Please try again.');
      setLoading(false);
    }
  }

  return (
    <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="mb-6 text-center">
        <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-slate-900 text-white">
          <Smartphone className="h-5 w-5" />
        </div>
        <h1 className="text-xl font-semibold tracking-tight text-slate-900">Field Visit App</h1>
        <p className="mt-1 text-sm text-slate-500">Tamil Nadu iPhone Distribution</p>
      </div>

      <div className="mb-5 grid grid-cols-2 rounded-xl bg-slate-100 p-1">
        <button
          type="button"
          onClick={() => {
            setMode('bdm');
            setError(null);
          }}
          className={`flex items-center justify-center gap-1.5 rounded-lg py-2.5 text-sm font-medium transition ${
            mode === 'bdm'
              ? 'bg-white text-slate-900 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Smartphone className="h-4 w-4" />
          BDM Login
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('manager');
            setError(null);
          }}
          className={`flex items-center justify-center gap-1.5 rounded-lg py-2.5 text-sm font-medium transition ${
            mode === 'manager'
              ? 'bg-white text-slate-900 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <ShieldCheck className="h-4 w-4" />
          Manager
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {mode === 'bdm' ? (
        <form onSubmit={handleBdmSubmit} className="space-y-4">
          <div>
            <label htmlFor="bdmCode" className="mb-1.5 block text-sm font-medium text-slate-700">
              BDM Code
            </label>
            <input
              id="bdmCode"
              type="text"
              autoComplete="username"
              autoCapitalize="characters"
              placeholder="BDM001"
              value={bdmCode}
              onChange={(e) => setBdmCode(e.target.value.toUpperCase())}
              required
              className="w-full rounded-xl border border-slate-300 px-3.5 py-3 text-base uppercase tracking-wider text-slate-900 outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10"
            />
          </div>

          <div>
            <label htmlFor="pin" className="mb-1.5 block text-sm font-medium text-slate-700">
              6-digit PIN
            </label>
            <input
              id="pin"
              type="password"
              inputMode="numeric"
              pattern="\d{6}"
              maxLength={6}
              autoComplete="current-password"
              placeholder="••••••"
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              required
              className="w-full rounded-xl border border-slate-300 px-3.5 py-3 text-center text-xl tracking-[0.5em] text-slate-900 outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10"
            />
          </div>

          <button
            type="submit"
            disabled={loading || bdmCode.trim().length < 4 || pin.length !== 6}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Lock className="h-4 w-4" />
            {loading ? 'Signing in…' : 'Sign in as BDM'}
          </button>

          <p className="text-center text-xs text-slate-500">
            You stay signed in for 30 days on this phone. Repeated wrong PINs temporarily lock sign-in.
          </p>
        </form>
      ) : (
        <form onSubmit={handleManagerSubmit} className="space-y-4">
          <div>
            <label htmlFor="email" className="mb-1.5 block text-sm font-medium text-slate-700">
              Manager Email
            </label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              placeholder="manager@company.in"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className="w-full rounded-xl border border-slate-300 px-3.5 py-3 text-base text-slate-900 outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10"
            />
          </div>

          <div>
            <label htmlFor="password" className="mb-1.5 block text-sm font-medium text-slate-700">
              Password
            </label>
            <input
              id="password"
              type="password"
              autoComplete="current-password"
              placeholder="Enter password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              className="w-full rounded-xl border border-slate-300 px-3.5 py-3 text-base text-slate-900 outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10"
            />
          </div>

          <button
            type="submit"
            disabled={loading || !email || !password}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ShieldCheck className="h-4 w-4" />
            {loading ? 'Signing in…' : 'Sign in as Manager'}
          </button>
        </form>
      )}
    </div>
  );
}
