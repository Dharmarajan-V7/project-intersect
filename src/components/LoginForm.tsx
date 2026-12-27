'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ShieldCheck, Smartphone, Lock, AlertTriangle } from 'lucide-react';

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
    <div className="relative z-10 w-full max-w-md border border-white/25 bg-white p-6 shadow-2xl sm:p-7">
      <div className="mb-5 grid grid-cols-2 border border-[#E6DEDE] bg-[#FAF7F7] p-1">
        <button
          type="button"
          onClick={() => {
            setMode('bdm');
            setError(null);
          }}
          className={`flex min-h-[42px] items-center justify-center gap-1.5 py-2 text-sm font-medium transition ${
            mode === 'bdm'
              ? 'bg-[#C8102E] text-white'
              : 'text-[#1A1A1A]/75 hover:text-[#1A1A1A]'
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
          className={`flex min-h-[42px] items-center justify-center gap-1.5 py-2 text-sm font-medium transition ${
            mode === 'manager'
              ? 'bg-[#C8102E] text-white'
              : 'text-[#1A1A1A]/75 hover:text-[#1A1A1A]'
          }`}
        >
          <ShieldCheck className="h-4 w-4" />
          Manager
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2 border border-[#7F1D1D]/40 bg-[#FEF2F2] px-3.5 py-2.5 text-sm text-[#7F1D1D]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {mode === 'bdm' ? (
        <form onSubmit={handleBdmSubmit} className="space-y-4">
          <div>
            <label htmlFor="bdmCode" className="mb-1.5 block text-sm font-medium text-[#1A1A1A]">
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
              className="w-full border border-[#C8BABA] bg-[#FAF7F7] px-3.5 py-3 text-base uppercase tracking-wider text-[#1A1A1A] outline-none focus:border-[#C8102E] focus:bg-white focus:ring-2 focus:ring-[#FF5A6E]/30"
            />
          </div>

          <div>
            <label htmlFor="pin" className="mb-1.5 block text-sm font-medium text-[#1A1A1A]">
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
              className="w-full border border-[#C8BABA] bg-[#FAF7F7] px-3.5 py-3 text-center text-xl tracking-[0.5em] text-[#1A1A1A] outline-none focus:border-[#C8102E] focus:bg-white focus:ring-2 focus:ring-[#FF5A6E]/30"
            />
          </div>

          <button
            type="submit"
            disabled={loading || bdmCode.trim().length < 4 || pin.length !== 6}
            className="btn-primary w-full text-sm"
          >
            <Lock className="h-4 w-4" />
            {loading ? 'Signing in…' : 'Sign in as BDM'}
          </button>

          <p className="text-center text-xs text-[#5C1F29]">
            You stay signed in for 30 days on this phone. Repeated wrong PINs temporarily lock sign-in.
          </p>
        </form>
      ) : (
        <form onSubmit={handleManagerSubmit} className="space-y-4">
          <div>
            <label htmlFor="email" className="mb-1.5 block text-sm font-medium text-[#1A1A1A]">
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
              className="w-full border border-[#C8BABA] bg-[#FAF7F7] px-3.5 py-3 text-base text-[#1A1A1A] outline-none focus:border-[#C8102E] focus:bg-white focus:ring-2 focus:ring-[#FF5A6E]/30"
            />
          </div>

          <div>
            <label htmlFor="password" className="mb-1.5 block text-sm font-medium text-[#1A1A1A]">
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
              className="w-full border border-[#C8BABA] bg-[#FAF7F7] px-3.5 py-3 text-base text-[#1A1A1A] outline-none focus:border-[#C8102E] focus:bg-white focus:ring-2 focus:ring-[#FF5A6E]/30"
            />
          </div>

          <button
            type="submit"
            disabled={loading || !email || !password}
            className="btn-primary w-full text-sm"
          >
            <ShieldCheck className="h-4 w-4" />
            {loading ? 'Signing in…' : 'Sign in as Manager'}
          </button>
        </form>
      )}
    </div>
  );
}
