'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { Tv, Lock, Mail, AlertCircle, Loader2 } from 'lucide-react';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const supabase = createClient();
      const { data, error: authError } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (authError) {
        setError('Credenciais inválidas. Verifique seu e-mail e senha.');
        setLoading(false);
        return;
      }

      if (data.user) {
        const { data: adminProfile, error: profileError } = await supabase
          .from('admin_profiles')
          .select('id, is_active')
          .eq('id', data.user.id)
          .single();

        if (profileError || !adminProfile || !adminProfile.is_active) {
          await supabase.auth.signOut();
          setError(
            `Acesso negado. Este usuário não possui permissão administrativa.${
              profileError ? ` (${profileError.message})` : ''
            }`
          );
          setLoading(false);
          return;
        }
      }

      router.push('/');
      router.refresh();
    } catch {
      setError('Erro inesperado ao conectar com o servidor.');
      setLoading(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#0A0A0C] px-4">
      {/* Ambient red glow */}
      <div className="pointer-events-none absolute -top-40 left-1/2 h-96 w-96 -translate-x-1/2 rounded-full bg-[#E50914]/20 blur-[140px]" />

      <div className="relative z-10 w-full max-w-md rounded-2xl border border-zinc-800/80 bg-[#141418]/95 p-8 shadow-2xl backdrop-blur-xl">
        <div className="mb-8 flex flex-col items-center text-center">
          <img
            src="/logo.png"
            alt="LAUCH BOX FLIX"
            className="mb-3 h-16 w-auto object-contain"
          />
          <p className="mt-1 text-sm text-zinc-400">
            Painel Administrativo de Dispositivos
          </p>
        </div>

        {error && (
          <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-red-500/30 bg-red-500/10 p-3.5 text-sm text-red-400">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleLogin} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-zinc-400">
              E-mail Administrativo
            </label>
            <div className="relative">
              <Mail className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@lauchboxflix.com"
                className="w-full rounded-xl border border-zinc-800 bg-[#0A0A0C] py-3 pl-10 pr-4 text-sm text-white placeholder-zinc-600 outline-none transition focus:border-[#E50914] focus:ring-1 focus:ring-[#E50914]"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-zinc-400">
              Senha
            </label>
            <div className="relative">
              <Lock className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl border border-zinc-800 bg-[#0A0A0C] py-3 pl-10 pr-4 text-sm text-white placeholder-zinc-600 outline-none transition focus:border-[#E50914] focus:ring-1 focus:ring-[#E50914]"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-[#E50914] py-3 text-sm font-semibold text-white shadow-lg shadow-[#E50914]/25 transition hover:bg-[#F6121D] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Autenticando...
              </>
            ) : (
              'Entrar no Painel'
            )}
          </button>
        </form>

        <div className="mt-6 text-center text-xs text-zinc-400">
          Não tem conta?{' '}
          <a href="/register" className="font-semibold text-[#E50914] hover:underline">
            Criar teste grátis de 8 horas →
          </a>
        </div>
      </div>
    </div>
  );
}
