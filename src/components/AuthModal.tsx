import React, { useState } from 'react';
import { Lock, KeyRound, ShieldAlert, Eye, EyeOff } from 'lucide-react';

interface AuthModalProps {
  onLogin: (password: string) => Promise<{ success: boolean; error?: string }>;
}

export const AuthModal: React.FC<AuthModalProps> = ({ onLogin }) => {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const value = password.trim();
    if (!value || loading) return;

    setLoading(true);
    setError('');

    try {
      const res = await onLogin(value);
      if (!res.success) {
        setError(res.error || 'Invalid credentials');
      }
    } catch (e: any) {
      setError(e.message || 'Login error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-vault-950/95 backdrop-blur-md px-4">
      <div className="w-full max-w-sm rounded-3xl bg-vault-900 border border-vault-800 p-6 shadow-2xl text-center">
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-blue-600/10 border border-blue-500/20 text-blue-500 shadow-inner">
          <Lock className="h-8 w-8" />
        </div>

        <h1 className="text-2xl font-bold tracking-tight text-white">CloudVault</h1>
        <p className="mt-1 text-sm text-slate-400">Enter master password to unlock</p>

        {error && (
          <div className="mt-4 flex items-center gap-2 rounded-xl bg-red-500/10 border border-red-500/20 px-3 py-2 text-xs text-red-400">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span className="text-left">{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div className="relative">
            <input
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (error) setError('');
              }}
              placeholder="Enter master password..."
              className="w-full text-base bg-vault-950 border border-vault-700 rounded-xl py-3 pl-4 pr-11 text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors"
              disabled={loading}
              autoFocus
              autoComplete="current-password"
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 transition-colors p-1"
              title={showPassword ? 'Hide password' : 'Show password'}
              tabIndex={-1}
            >
              {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
            </button>
          </div>

          <button
            type="submit"
            disabled={loading || !password.trim()}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-500 active:bg-blue-700 py-3 font-medium text-white transition-colors disabled:opacity-50 shadow-lg shadow-blue-600/20"
          >
            {loading ? (
              <div className="h-5 w-5 animate-spin rounded-full border-2 border-white border-t-transparent" />
            ) : (
              <>
                <KeyRound className="h-4 w-4" />
                <span>Unlock Vault</span>
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
};
