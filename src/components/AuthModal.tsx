import React, { useState } from 'react';
import { Lock, KeyRound, ShieldAlert, CheckCircle2 } from 'lucide-react';

interface AuthModalProps {
  onLogin: (password: string) => Promise<{ success: boolean; error?: string }>;
}

export const AuthModal: React.FC<AuthModalProps> = ({ onLogin }) => {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showText, setShowText] = useState(false);

  const handleSubmit = async (valToSubmit?: string) => {
    const value = (valToSubmit !== undefined ? valToSubmit : pin).trim();
    if (!value) return;

    setLoading(true);
    setError('');

    try {
      const res = await onLogin(value);
      if (!res.success) {
        setError(res.error || 'Invalid credentials');
        setPin('');
      }
    } catch (e: any) {
      setError(e.message || 'Login error');
    } finally {
      setLoading(false);
    }
  };

  const handleNumClick = (digit: string) => {
    if (loading) return;
    setError('');
    const newPin = pin + digit;
    setPin(newPin);
  };

  const handleDelete = () => {
    if (loading) return;
    setError('');
    setPin(prev => prev.slice(0, -1));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-vault-950/95 backdrop-blur-md px-4">
      <div className="w-full max-w-sm rounded-3xl bg-vault-900 border border-vault-800 p-6 shadow-2xl text-center">
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-blue-600/10 border border-blue-500/20 text-blue-500 shadow-inner">
          <Lock className="h-8 w-8" />
        </div>

        <h1 className="text-2xl font-bold tracking-tight text-white">CloudVault</h1>
        <p className="mt-1 text-sm text-slate-400">Enter master PIN or password to unlock</p>

        {error && (
          <div className="mt-4 flex items-center gap-2 rounded-xl bg-red-500/10 border border-red-500/20 px-3 py-2 text-xs text-red-400">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span className="text-left">{error}</span>
          </div>
        )}

        {/* Input box */}
        <div className="mt-5 relative">
          <input
            type={showText ? 'text' : 'password'}
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSubmit();
            }}
            placeholder="••••••"
            className="w-full text-center text-2xl tracking-widest font-mono bg-vault-950 border border-vault-700 rounded-xl py-3 px-4 text-white focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
            disabled={loading}
            autoFocus
          />
          <button
            type="button"
            onClick={() => setShowText(!showText)}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400 hover:text-slate-200"
          >
            {showText ? 'Hide' : 'Show'}
          </button>
        </div>

        {/* Numeric keypad for mobile */}
        <div className="mt-5 grid grid-cols-3 gap-2.5">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(num => (
            <button
              key={num}
              type="button"
              onClick={() => handleNumClick(num)}
              disabled={loading}
              className="h-12 rounded-xl bg-vault-850 hover:bg-vault-800 active:scale-95 text-lg font-semibold text-slate-200 transition-all border border-vault-800"
            >
              {num}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setPin('')}
            disabled={loading || !pin}
            className="h-12 rounded-xl bg-vault-850/60 hover:bg-vault-800 text-xs font-medium text-slate-400 transition-all border border-vault-800"
          >
            Clear
          </button>
          <button
            type="button"
            onClick={() => handleNumClick('0')}
            disabled={loading}
            className="h-12 rounded-xl bg-vault-850 hover:bg-vault-800 active:scale-95 text-lg font-semibold text-slate-200 transition-all border border-vault-800"
          >
            0
          </button>
          <button
            type="button"
            onClick={handleDelete}
            disabled={loading || !pin}
            className="h-12 rounded-xl bg-vault-850/60 hover:bg-vault-800 active:scale-95 text-xs font-medium text-slate-400 transition-all border border-vault-800"
          >
            ⌫
          </button>
        </div>

        {/* Unlock Button */}
        <button
          type="button"
          onClick={() => handleSubmit()}
          disabled={loading || !pin}
          className="mt-5 w-full flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-500 active:bg-blue-700 py-3 font-medium text-white transition-colors disabled:opacity-50"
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
      </div>
    </div>
  );
};
