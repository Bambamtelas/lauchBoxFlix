'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AdminShell } from '@/components/AdminShell';
import { createClient } from '@/lib/supabase/client';
import type { Device } from '@/types/database';
import {
  Tv,
  CheckCircle2,
  ShieldAlert,
  Clock,
  Wifi,
  ArrowRight,
  RefreshCw,
} from 'lucide-react';

export default function DashboardPage() {
  const [devices, setDevices] = useState<Device[]>([]);
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState<number>(0);

  const fetchDashboard = async () => {
    setLoading(true);
    const supabase = createClient();
    // Auto-expire overdue devices before reading metrics
    await supabase.rpc('expire_overdue_devices');
    const { data } = await supabase
      .from('devices')
      .select('*')
      .order('last_seen_at', { ascending: false, nullsFirst: false });

    setDevices((data as Device[]) || []);
    setNow(Date.now());
    setLoading(false);
  };

  useEffect(() => {
    fetchDashboard();
  }, []);

  const total = devices.length;
  const active = devices.filter((d) => d.license_status === 'ACTIVE').length;
  const blocked = devices.filter((d) => d.license_status === 'BLOCKED').length;
  const expired = devices.filter((d) => d.license_status === 'EXPIRED').length;
  const recentOnline = devices.filter(
    (d) => d.last_seen_at && now > 0 && now - new Date(d.last_seen_at).getTime() <= 24 * 60 * 60 * 1000
  ).length;

  const stats = [
    { label: 'Total de Dispositivos', value: total, icon: Tv, color: 'text-white', bg: 'bg-zinc-800/80' },
    { label: 'Dispositivos Liberados', value: active, icon: CheckCircle2, color: 'text-emerald-400', bg: 'bg-emerald-500/10' },
    { label: 'Dispositivos Bloqueados', value: blocked, icon: ShieldAlert, color: 'text-[#E50914]', bg: 'bg-[#E50914]/15' },
    { label: 'Dispositivos Vencidos', value: expired, icon: Clock, color: 'text-amber-400', bg: 'bg-amber-500/10' },
    { label: 'Conectados (24h)', value: recentOnline, icon: Wifi, color: 'text-sky-400', bg: 'bg-sky-500/10' },
  ];

  return (
    <AdminShell>
      <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Dashboard</h1>
          <p className="mt-1 text-sm text-zinc-400">
            Visão geral da plataforma LAUCH BOX FLIX
          </p>
        </div>
        <button
          onClick={fetchDashboard}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-xl border border-zinc-800 bg-[#141418] px-4 py-2.5 text-sm font-medium text-zinc-200 transition hover:border-zinc-700 hover:bg-zinc-800"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Atualizar
        </button>
      </div>

      {/* Stat Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <div
              key={stat.label}
              className="rounded-2xl border border-zinc-800/80 bg-[#141418] p-5 transition hover:border-zinc-700"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium uppercase tracking-wider text-zinc-400">
                  {stat.label}
                </span>
                <div className={`rounded-lg p-2 ${stat.bg}`}>
                  <Icon className={`h-4 w-4 ${stat.color}`} />
                </div>
              </div>
              <p className="mt-3 text-3xl font-bold text-white">
                {loading ? '—' : stat.value}
              </p>
            </div>
          );
        })}
      </div>

      {/* Recent Connections */}
      <div className="mt-8 rounded-2xl border border-zinc-800/80 bg-[#141418] p-6">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-white">Atividade Recente</h2>
          <Link
            href="/devices"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#E50914] hover:underline"
          >
            Gerenciar todos
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        {devices.length === 0 ? (
          <p className="py-8 text-center text-sm text-zinc-500">
            Nenhum dispositivo cadastrado ainda. Acesse a aba Dispositivos para cadastrar o primeiro aparelho.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-zinc-800 text-xs uppercase tracking-wider text-zinc-500">
                  <th className="pb-3 pr-4">Dispositivo</th>
                  <th className="pb-3 pr-4">Código</th>
                  <th className="pb-3 pr-4">Cliente</th>
                  <th className="pb-3 pr-4">Status</th>
                  <th className="pb-3 pr-4">Vencimento</th>
                  <th className="pb-3">Último Contato</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60">
                {devices.slice(0, 8).map((device) => (
                  <tr key={device.id} className="hover:bg-zinc-800/30">
                    <td className="py-3.5 pr-4 font-medium text-white">{device.device_name}</td>
                    <td className="py-3.5 pr-4 font-mono text-xs text-zinc-400">{device.device_code}</td>
                    <td className="py-3.5 pr-4 text-zinc-300">{device.customer_name || '—'}</td>
                    <td className="py-3.5 pr-4">
                      <StatusBadge status={device.license_status} />
                    </td>
                    <td className="py-3.5 pr-4 text-zinc-400">
                      {device.expiration_date
                        ? new Date(device.expiration_date).toLocaleDateString('pt-BR')
                        : '—'}
                    </td>
                    <td className="py-3.5 text-zinc-400">
                      {device.last_seen_at
                        ? new Date(device.last_seen_at).toLocaleString('pt-BR')
                        : 'Nunca'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </AdminShell>
  );
}

function StatusBadge({ status }: { status: Device['license_status'] }) {
  const map = {
    ACTIVE: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
    BLOCKED: 'bg-[#E50914]/15 text-[#E50914] border-[#E50914]/30',
    EXPIRED: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
    PENDING: 'bg-zinc-700/40 text-zinc-300 border-zinc-600/40',
  };
  const labels = {
    ACTIVE: 'LIBERADO',
    BLOCKED: 'BLOQUEADO',
    EXPIRED: 'VENCIDO',
    PENDING: 'PENDENTE',
  };
  return (
    <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${map[status]}`}>
      {labels[status]}
    </span>
  );
}
