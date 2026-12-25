'use client';

import { useEffect, useState } from 'react';
import { AdminShell } from '@/components/AdminShell';
import { createClient } from '@/lib/supabase/client';
import { getMyTenantId } from '@/lib/supabase/tenant';
import type { Device } from '@/types/database';
import {
  Plus,
  Search,
  ShieldBan,
  ShieldCheck,
  CalendarPlus,
  RefreshCw,
  X,
  KeyRound,
} from 'lucide-react';

const LICENSE_PRESETS = [7, 15, 30, 60, 90, 180, 365];

function generateCode(prefix: string, len = 8) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < len; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return `${prefix}-${out}`;
}

export default function DevicesPage() {
  const [devices, setDevices] = useState<Device[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');

  // Create modal
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCustomer, setNewCustomer] = useState('');
  const [newMode, setNewMode] = useState<'NORMAL' | 'MANAGED'>('NORMAL');
  const [submitting, setSubmitting] = useState(false);

  // License modal
  const [licenseTarget, setLicenseTarget] = useState<Device | null>(null);
  const [customDate, setCustomDate] = useState('');

  // App policies modal
  const [appsTarget, setAppsTarget] = useState<Device | null>(null);
  const [appPolicies, setAppPolicies] = useState<
    { id?: string; package_name: string; app_label: string; is_favorite: boolean; is_allowed: boolean }[]
  >([]);
  const [newPkg, setNewPkg] = useState('');
  const [newLabel, setNewLabel] = useState('');

  const fetchDevices = async () => {
    setLoading(true);
    const supabase = createClient();
    await supabase.rpc('expire_overdue_devices');
    const { data } = await supabase
      .from('devices')
      .select('*')
      .order('created_at', { ascending: false });
    setDevices((data as Device[]) || []);
    setLoading(false);
  };

  useEffect(() => {
    fetchDevices();
  }, []);

  const handleCreateDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    const supabase = createClient();
    const tenantId = await getMyTenantId(supabase);
    if (!tenantId) {
      setSubmitting(false);
      alert('Tenant não identificado para o usuário atual.');
      return;
    }
    const device_code = generateCode('LBF', 8);
    const activation_code = generateCode('ACT', 6);

    const { error } = await supabase.from('devices').insert({
      tenant_id: tenantId,
      device_code,
      activation_code,
      device_name: newName.trim(),
      customer_name: newCustomer.trim() || null,
      device_mode: newMode,
      activation_status: 'PENDING',
      license_status: 'PENDING',
    });

    setSubmitting(false);
    if (!error) {
      setShowCreate(false);
      setNewName('');
      setNewCustomer('');
      fetchDevices();
    } else {
      alert('Erro ao cadastrar dispositivo: ' + error.message);
    }
  };

  const handleGrantDays = async (deviceId: string, days: number) => {
    const supabase = createClient();
    const { error } = await supabase.rpc('grant_device_license', {
      p_device_id: deviceId,
      p_days: days,
      p_custom_expiration: null,
    });
    if (error) {
      alert('Erro ao liberar licença: ' + error.message);
    } else {
      setLicenseTarget(null);
      fetchDevices();
    }
  };

  const handleGrantCustomDate = async (deviceId: string) => {
    if (!customDate) return;
    const supabase = createClient();
    const iso = new Date(`${customDate}T23:59:59`).toISOString();
    const { error } = await supabase.rpc('grant_device_license', {
      p_device_id: deviceId,
      p_days: null,
      p_custom_expiration: iso,
    });
    if (error) {
      alert('Erro ao definir data: ' + error.message);
    } else {
      setLicenseTarget(null);
      setCustomDate('');
      fetchDevices();
    }
  };

  const handleRenewFixedDay = async (deviceId: string, months = 1) => {
    const supabase = createClient();
    const { error } = await supabase.rpc('renew_device_fixed_day', {
      p_device_id: deviceId,
      p_months: months,
    });
    if (error) {
      alert('Erro ao renovar por data fixa: ' + error.message);
    } else {
      setLicenseTarget(null);
      fetchDevices();
    }
  };

  const handleBlock = async (deviceId: string) => {
    const supabase = createClient();
    const { error } = await supabase.rpc('block_device', {
      p_device_id: deviceId,
      p_reason: 'Bloqueio manual pelo administrador',
    });
    if (error) alert('Erro ao bloquear: ' + error.message);
    else fetchDevices();
  };

  const handleUnblock = async (deviceId: string) => {
    const supabase = createClient();
    const { error } = await supabase.rpc('unblock_device', {
      p_device_id: deviceId,
    });
    if (error) alert('Erro ao desbloquear: ' + error.message);
    else fetchDevices();
  };

  const openAppsModal = async (device: Device) => {
    setAppsTarget(device);
    const supabase = createClient();
    const { data } = await supabase
      .from('device_app_policies')
      .select('id, package_name, app_label, is_favorite, is_allowed')
      .eq('device_id', device.id)
      .order('sort_order', { ascending: true });
    setAppPolicies(data || []);
  };

  const handleAddAppPolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!appsTarget || !newPkg.trim()) return;
    const supabase = createClient();
    const { error } = await supabase.from('device_app_policies').upsert(
      {
        device_id: appsTarget.id,
        package_name: newPkg.trim(),
        app_label: newLabel.trim() || newPkg.trim(),
        is_favorite: true,
        is_allowed: true,
      },
      { onConflict: 'device_id,package_name' }
    );
    if (!error) {
      setNewPkg('');
      setNewLabel('');
      openAppsModal(appsTarget);
    }
  };

  const handleTogglePolicy = async (pkg: string, field: 'is_favorite' | 'is_allowed', val: boolean) => {
    if (!appsTarget) return;
    const supabase = createClient();
    await supabase
      .from('device_app_policies')
      .update({ [field]: val })
      .eq('device_id', appsTarget.id)
      .eq('package_name', pkg);
    openAppsModal(appsTarget);
  };

  const filtered = devices.filter((d) => {
    const q = search.toLowerCase();
    const matchesSearch =
      d.device_name.toLowerCase().includes(q) ||
      d.device_code.toLowerCase().includes(q) ||
      (d.customer_name || '').toLowerCase().includes(q) ||
      (d.activation_code || '').toLowerCase().includes(q);
    const matchesStatus = statusFilter === 'ALL' || d.license_status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  return (
    <AdminShell>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">DISPOSITIVOS</h1>
          <p className="mt-1 text-sm text-zinc-400">
            Cadastre aparelhos, libere licenças e controle bloqueios em tempo real.
          </p>
        </div>
        <div className="flex gap-2.5">
          <button
            onClick={fetchDevices}
            className="inline-flex items-center gap-2 rounded-xl border border-zinc-800 bg-[#141418] px-3.5 py-2.5 text-sm font-medium text-zinc-200 hover:bg-zinc-800"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            onClick={() => setShowCreate(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-[#E50914] px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-[#E50914]/25 transition hover:bg-[#F6121D]"
          >
            <Plus className="h-4 w-4" />
            Novo Dispositivo
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="mb-6 flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Pesquisar por nome, código do aparelho, código de ativação ou cliente..."
            className="w-full rounded-xl border border-zinc-800 bg-[#141418] py-2.5 pl-10 pr-4 text-sm text-white placeholder-zinc-500 outline-none focus:border-[#E50914]"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-xl border border-zinc-800 bg-[#141418] px-4 py-2.5 text-sm text-white outline-none focus:border-[#E50914]"
        >
          <option value="ALL">Todos os status</option>
          <option value="ACTIVE">Liberados</option>
          <option value="BLOCKED">Bloqueados</option>
          <option value="EXPIRED">Vencidos</option>
          <option value="PENDING">Pendentes</option>
        </select>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-2xl border border-zinc-800/80 bg-[#141418]">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-zinc-800 bg-zinc-900/40 text-xs uppercase tracking-wider text-zinc-500">
                <th className="px-4 py-3.5">Dispositivo / Cliente</th>
                <th className="px-4 py-3.5">ID / Ativação</th>
                <th className="px-4 py-3.5">Situação</th>
                <th className="px-4 py-3.5">Vencimento</th>
                <th className="px-4 py-3.5">Último Contato / Versão</th>
                <th className="px-4 py-3.5 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/60">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-zinc-500">
                    {loading ? 'Carregando dispositivos...' : 'Nenhum dispositivo encontrado.'}
                  </td>
                </tr>
              ) : (
                filtered.map((device) => (
                  <tr key={device.id} className="hover:bg-zinc-800/30">
                    <td className="px-4 py-4">
                      <div className="font-semibold text-white">{device.device_name}</div>
                      <div className="text-xs text-zinc-400">
                        {device.customer_name || 'Sem cliente vinculado'} • {device.device_mode}
                      </div>
                    </td>
                    <td className="px-4 py-4 font-mono text-xs">
                      <div className="text-zinc-200">{device.device_code}</div>
                      {device.activation_code && (
                        <div className="mt-0.5 flex items-center gap-1 text-amber-400">
                          <KeyRound className="h-3 w-3" />
                          {device.activation_code} ({device.activation_status})
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-4">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          device.license_status === 'ACTIVE'
                            ? 'bg-emerald-500/15 text-emerald-400'
                            : device.license_status === 'BLOCKED'
                            ? 'bg-[#E50914]/15 text-[#E50914]'
                            : device.license_status === 'EXPIRED'
                            ? 'bg-amber-500/15 text-amber-400'
                            : 'bg-zinc-700/40 text-zinc-300'
                        }`}
                      >
                        {device.license_status}
                      </span>
                    </td>
                    <td className="px-4 py-4 text-xs text-zinc-300">
                      {device.expiration_date
                        ? new Date(device.expiration_date).toLocaleString('pt-BR')
                        : 'Não definida'}
                    </td>
                    <td className="px-4 py-4 text-xs text-zinc-400">
                      <div>
                        {device.last_seen_at
                          ? new Date(device.last_seen_at).toLocaleString('pt-BR')
                          : 'Nunca conectou'}
                      </div>
                      <div className="text-zinc-500">
                        APK: {device.app_version || '—'}
                      </div>
                    </td>
                    <td className="px-4 py-4 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          onClick={() => openAppsModal(device)}
                          className="inline-flex items-center gap-1 rounded-lg bg-zinc-800 px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
                          title="Gerenciar Aplicativos"
                        >
                          Apps
                        </button>
                        <button
                          onClick={() => setLicenseTarget(device)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-700"
                          title="Liberar ou Renovar Licença"
                        >
                          <CalendarPlus className="h-3.5 w-3.5 text-emerald-400" />
                          Liberar
                        </button>
                        {device.license_status === 'BLOCKED' ? (
                          <button
                            onClick={() => handleUnblock(device.id)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600/20 px-3 py-1.5 text-xs font-semibold text-emerald-400 hover:bg-emerald-600/30"
                          >
                            <ShieldCheck className="h-3.5 w-3.5" />
                            DESBLOQUEAR
                          </button>
                        ) : (
                          <button
                            onClick={() => handleBlock(device.id)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#E50914]/20 px-3 py-1.5 text-xs font-semibold text-[#E50914] hover:bg-[#E50914]/30"
                          >
                            <ShieldBan className="h-3.5 w-3.5" />
                            BLOQUEAR
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create Device Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-[#141418] p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-bold text-white">Cadastrar Dispositivo</h2>
              <button onClick={() => setShowCreate(false)} className="text-zinc-400 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleCreateDevice} className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-medium uppercase text-zinc-400">
                  Nome do Dispositivo
                </label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Ex: TV Box Sala 01"
                  className="w-full rounded-xl border border-zinc-800 bg-[#0A0A0C] px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#E50914]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium uppercase text-zinc-400">
                  Nome do Cliente
                </label>
                <input
                  type="text"
                  value={newCustomer}
                  onChange={(e) => setNewCustomer(e.target.value)}
                  placeholder="Ex: João Silva"
                  className="w-full rounded-xl border border-zinc-800 bg-[#0A0A0C] px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#E50914]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium uppercase text-zinc-400">
                  Modo de Operação
                </label>
                <select
                  value={newMode}
                  onChange={(e) => setNewMode(e.target.value as 'NORMAL' | 'MANAGED')}
                  className="w-full rounded-xl border border-zinc-800 bg-[#0A0A0C] px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#E50914]"
                >
                  <option value="NORMAL">MODO NORMAL (APK Convencional)</option>
                  <option value="MANAGED">MODO GERENCIADO (Device Owner)</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-xl bg-[#E50914] py-2.5 text-sm font-semibold text-white hover:bg-[#F6121D] disabled:opacity-50"
              >
                {submitting ? 'Cadastrando...' : 'Gerar Código e Cadastrar'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* License Modal */}
      {licenseTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-[#141418] p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-white">Liberar / Renovar Licença</h2>
                <p className="text-xs text-zinc-400">
                  {licenseTarget.device_name} ({licenseTarget.device_code})
                </p>
              </div>
              <button onClick={() => setLicenseTarget(null)} className="text-zinc-400 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>

            <p className="mb-3 text-xs text-zinc-400">
              Se o dispositivo já estiver ativo, os novos dias serão somados ao vencimento atual.
            </p>

            <button
              onClick={() => handleRenewFixedDay(licenseTarget.id, 1)}
              className="mb-3 w-full rounded-xl bg-[#E50914] py-2.5 text-sm font-bold text-white shadow-lg shadow-[#E50914]/25 transition hover:bg-[#F6121D]"
            >
              Renovar +1 Mês (Data Fixa)
            </button>

            <div className="grid grid-cols-3 gap-2">
              {LICENSE_PRESETS.map((days) => (
                <button
                  key={days}
                  onClick={() => handleGrantDays(licenseTarget.id, days)}
                  className="rounded-xl border border-zinc-800 bg-[#0A0A0C] py-2.5 text-sm font-semibold text-white transition hover:border-[#E50914] hover:bg-[#E50914]/15"
                >
                  +{days} dias
                </button>
              ))}
            </div>

            <div className="mt-5 border-t border-zinc-800 pt-4">
              <label className="mb-1.5 block text-xs font-medium uppercase text-zinc-400">
                Ou definir data personalizada
              </label>
              <div className="flex gap-2">
                <input
                  type="date"
                  value={customDate}
                  onChange={(e) => setCustomDate(e.target.value)}
                  className="flex-1 rounded-xl border border-zinc-800 bg-[#0A0A0C] px-3 py-2 text-sm text-white outline-none focus:border-[#E50914]"
                />
                <button
                  onClick={() => handleGrantCustomDate(licenseTarget.id)}
                  disabled={!customDate}
                  className="rounded-xl bg-[#E50914] px-4 py-2 text-sm font-semibold text-white hover:bg-[#F6121D] disabled:opacity-50"
                >
                  Aplicar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* App Policies Modal */}
      {appsTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl border border-zinc-800 bg-[#141418] p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-white">Aplicativos — {appsTarget.device_name}</h2>
                <p className="text-xs text-zinc-400">Defina favoritos, permitidos e bloqueados</p>
              </div>
              <button onClick={() => setAppsTarget(null)} className="text-zinc-400 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleAddAppPolicy} className="mb-4 flex gap-2">
              <input
                type="text"
                required
                value={newPkg}
                onChange={(e) => setNewPkg(e.target.value)}
                placeholder="Pacote (ex: com.netflix.ninja)"
                className="flex-1 rounded-xl border border-zinc-800 bg-[#0A0A0C] px-3 py-2 text-xs text-white outline-none focus:border-[#E50914]"
              />
              <input
                type="text"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                placeholder="Nome"
                className="w-28 rounded-xl border border-zinc-800 bg-[#0A0A0C] px-3 py-2 text-xs text-white outline-none focus:border-[#E50914]"
              />
              <button
                type="submit"
                className="rounded-xl bg-[#E50914] px-3 py-2 text-xs font-semibold text-white hover:bg-[#F6121D]"
              >
                Adicionar
              </button>
            </form>

            <div className="max-h-64 space-y-2 overflow-y-auto">
              {appPolicies.length === 0 ? (
                <p className="py-4 text-center text-xs text-zinc-500">Nenhuma regra cadastrada.</p>
              ) : (
                appPolicies.map((p) => (
                  <div
                    key={p.package_name}
                    className="flex items-center justify-between rounded-xl border border-zinc-800 bg-[#0A0A0C] px-3 py-2 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-white">{p.app_label || p.package_name}</div>
                      <div className="font-mono text-[11px] text-zinc-500">{p.package_name}</div>
                    </div>
                    <div className="flex gap-2">
                      <button
                        onClick={() => handleTogglePolicy(p.package_name, 'is_favorite', !p.is_favorite)}
                        className={`rounded-lg px-2 py-1 font-semibold ${
                          p.is_favorite ? 'bg-amber-500/20 text-amber-400' : 'bg-zinc-800 text-zinc-400'
                        }`}
                      >
                        {p.is_favorite ? '★ Favorito' : '☆ Favorito'}
                      </button>
                      <button
                        onClick={() => handleTogglePolicy(p.package_name, 'is_allowed', !p.is_allowed)}
                        className={`rounded-lg px-2 py-1 font-semibold ${
                          p.is_allowed ? 'bg-emerald-500/20 text-emerald-400' : 'bg-[#E50914]/20 text-[#E50914]'
                        }`}
                      >
                        {p.is_allowed ? 'Permitido' : 'Bloqueado'}
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
