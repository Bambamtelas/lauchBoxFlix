'use client';

import { useEffect, useState } from 'react';
import { AdminShell } from '@/components/AdminShell';
import { createClient } from '@/lib/supabase/client';
import { Crown, ShieldBan, ShieldCheck, CheckCircle2, RefreshCw } from 'lucide-react';

interface TenantRow {
  id: string;
  name: string;
  is_master: boolean;
  plan_type: 'TRIAL' | 'LIFETIME' | 'BLOCKED';
  trial_ends_at: string | null;
  max_devices: number;
  device_count: number;
  is_active: boolean;
  created_at: string;
}

export default function MasterPage() {
  const [tenants, setTenants] = useState<TenantRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const apiBase = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

  const loadTenants = async () => {
    setLoading(true);
    setError(null);
    const supabase = createClient();
    const { data: sessionData } = await supabase.auth.getSession();
    const jwt = sessionData.session?.access_token;
    if (!jwt) {
      setLoading(false);
      return;
    }
    try {
      const res = await fetch(`${apiBase}/master/tenants`, {
        headers: { Authorization: `Bearer ${jwt}` },
      });
      if (!res.ok) {
        setError('Acesso restrito ao Administrador Master.');
        setLoading(false);
        return;
      }
      const json = await res.json();
      setTenants(json.tenants || []);
    } catch {
      setError('Erro ao conectar com o backend.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTenants();
  }, []);

  const callMasterAction = async (url: string, method = 'POST', body?: object) => {
    const supabase = createClient();
    const { data: sessionData } = await supabase.auth.getSession();
    const jwt = sessionData.session?.access_token;
    if (!jwt) return;

    await fetch(`${apiBase}${url}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${jwt}`,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    loadTenants();
  };

  const totalClients = tenants.length;
  const lifetimeCount = tenants.filter((t) => t.plan_type === 'LIFETIME').length;
  const blockedCount = tenants.filter((t) => t.plan_type === 'BLOCKED' || !t.is_active).length;
  const totalDevices = tenants.reduce((acc, t) => acc + (t.device_count || 0), 0);

  return (
    <AdminShell>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-white">
            <Crown className="h-6 w-6 text-[#E50914]" />
            PAINEL MASTER
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Controle global de clientes, testes de 8h, acessos vitalícios e limites.
          </p>
        </div>
        <button
          onClick={loadTenants}
          className="inline-flex items-center gap-2 rounded-xl border border-zinc-800 bg-[#141418] px-4 py-2 text-sm text-zinc-200 hover:bg-zinc-800"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Atualizar
        </button>
      </div>

      {error ? (
        <div className="rounded-2xl border border-[#E50914]/30 bg-[#E50914]/10 p-6 text-sm text-[#E50914]">
          {error}
        </div>
      ) : (
        <>
          <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-zinc-800 bg-[#141418] p-5">
              <div className="text-xs uppercase text-zinc-400">Total de Clientes</div>
              <div className="mt-2 text-3xl font-bold text-white">{totalClients}</div>
            </div>
            <div className="rounded-2xl border border-zinc-800 bg-[#141418] p-5">
              <div className="text-xs uppercase text-zinc-400">Vitalícios</div>
              <div className="mt-2 text-3xl font-bold text-emerald-400">{lifetimeCount}</div>
            </div>
            <div className="rounded-2xl border border-zinc-800 bg-[#141418] p-5">
              <div className="text-xs uppercase text-zinc-400">Bloqueados</div>
              <div className="mt-2 text-3xl font-bold text-[#E50914]">{blockedCount}</div>
            </div>
            <div className="rounded-2xl border border-zinc-800 bg-[#141418] p-5">
              <div className="text-xs uppercase text-zinc-400">Total de TV Boxes</div>
              <div className="mt-2 text-3xl font-bold text-sky-400">{totalDevices}</div>
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-zinc-800 bg-[#141418]">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-zinc-800 bg-zinc-900/40 text-xs uppercase text-zinc-500">
                    <th className="px-4 py-3">Empresa / Cliente</th>
                    <th className="px-4 py-3">Plano</th>
                    <th className="px-4 py-3">Fim do Teste</th>
                    <th className="px-4 py-3">TV Boxes</th>
                    <th className="px-4 py-3 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/60">
                  {tenants.map((t) => (
                    <tr key={t.id} className="hover:bg-zinc-800/30">
                      <td className="px-4 py-3.5 font-semibold text-white">
                        {t.name} {t.is_master && <span className="ml-1 text-xs text-amber-400">(Master)</span>}
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            t.plan_type === 'LIFETIME'
                              ? 'bg-emerald-500/15 text-emerald-400'
                              : t.plan_type === 'BLOCKED'
                              ? 'bg-[#E50914]/15 text-[#E50914]'
                              : 'bg-amber-500/15 text-amber-400'
                          }`}
                        >
                          {t.plan_type}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-zinc-400">
                        {t.trial_ends_at ? new Date(t.trial_ends_at).toLocaleString('pt-BR') : '—'}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-zinc-300">
                        {t.device_count} / {t.max_devices}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        {!t.is_master && (
                          <div className="inline-flex flex-wrap gap-2">
                            {t.plan_type !== 'LIFETIME' && (
                              <button
                                onClick={() => callMasterAction(`/master/tenants/${t.id}/lifetime`)}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600/20 px-2.5 py-1 text-xs font-semibold text-emerald-400 hover:bg-emerald-600/30"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Vitalício
                              </button>
                            )}
                            <button
                              onClick={() => {
                                const val = window.prompt('Novo limite de TV Boxes:', String(t.max_devices));
                                if (val && Number(val) > 0) {
                                  callMasterAction(`/master/tenants/${t.id}/limit`, 'PATCH', {
                                    max_devices: Number(val),
                                  });
                                }
                              }}
                              className="rounded-lg bg-zinc-800 px-2.5 py-1 text-xs font-semibold text-zinc-200 hover:bg-zinc-700"
                            >
                              Limite
                            </button>
                            {t.plan_type === 'BLOCKED' ? (
                              <button
                                onClick={() => callMasterAction(`/master/tenants/${t.id}/unblock`)}
                                className="inline-flex items-center gap-1 rounded-lg bg-sky-600/20 px-2.5 py-1 text-xs font-semibold text-sky-400"
                              >
                                <ShieldCheck className="h-3.5 w-3.5" />
                                Desbloquear
                              </button>
                            ) : (
                              <button
                                onClick={() => callMasterAction(`/master/tenants/${t.id}/block`)}
                                className="inline-flex items-center gap-1 rounded-lg bg-[#E50914]/20 px-2.5 py-1 text-xs font-semibold text-[#E50914]"
                              >
                                <ShieldBan className="h-3.5 w-3.5" />
                                Bloquear
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </AdminShell>
  );
}
