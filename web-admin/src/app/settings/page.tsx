'use client';

import { useEffect, useState } from 'react';
import { AdminShell } from '@/components/AdminShell';
import { createClient } from '@/lib/supabase/client';
import { getMyTenantId } from '@/lib/supabase/tenant';
import type { AppSettings } from '@/types/database';
import { Save, Upload, CheckCircle2 } from 'lucide-react';

export default function SettingsPage() {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState(false);
  const [mpConfigured, setMpConfigured] = useState(false);
  const [mpTokenInput, setMpTokenInput] = useState('');
  const [mpSaving, setMpSaving] = useState(false);

  const apiBase = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

  useEffect(() => {
    const load = async () => {
      const supabase = createClient();
      const [{ data }, { data: sessionData }] = await Promise.all([
        supabase.from('app_settings').select('*').limit(1).single(),
        supabase.auth.getSession(),
      ]);
      if (data) setSettings(data as AppSettings);
      const jwt = sessionData.session?.access_token;
      if (jwt) {
        try {
          const res = await fetch(`${apiBase}/admin/payments/mercadopago`, {
            headers: { Authorization: `Bearer ${jwt}` },
          });
          if (res.ok) {
            const mp = await res.json();
            setMpConfigured(Boolean(mp.configured));
          }
        } catch {
          // Backend offline
        }
      }
      setLoading(false);
    };
    load();
  }, [apiBase]);

  const handleSaveMp = async () => {
    if (!settings) return;
    setMpSaving(true);
    const supabase = createClient();
    const { data: sessionData } = await supabase.auth.getSession();
    const jwt = sessionData.session?.access_token;
    if (!jwt) {
      setMpSaving(false);
      return;
    }
    try {
      const res = await fetch(`${apiBase}/admin/payments/mercadopago`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${jwt}`,
        },
        body: JSON.stringify({
          access_token: mpTokenInput.trim() || undefined,
          enabled: Boolean(settings.payment_mp_enabled),
        }),
      });
      if (res.ok) {
        const mp = await res.json();
        setMpConfigured(Boolean(mp.configured));
        setSettings({ ...settings, payment_mp_enabled: Boolean(mp.enabled) });
        setMpTokenInput('');
      }
    } finally {
      setMpSaving(false);
    }
  };

  const handleRemoveMp = async () => {
    if (!settings) return;
    setMpSaving(true);
    const supabase = createClient();
    const { data: sessionData } = await supabase.auth.getSession();
    const jwt = sessionData.session?.access_token;
    if (!jwt) {
      setMpSaving(false);
      return;
    }
    try {
      const res = await fetch(`${apiBase}/admin/payments/mercadopago`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${jwt}` },
      });
      if (res.ok) {
        setMpConfigured(false);
        setSettings({ ...settings, payment_mp_enabled: false });
        setMpTokenInput('');
      }
    } finally {
      setMpSaving(false);
    }
  };

  const handleUpload = async (file: File, field: 'logo_url' | 'background_url') => {
    if (!settings) return;
    const supabase = createClient();
    const tenantId = await getMyTenantId(supabase);
    if (!tenantId) {
      alert('Tenant não identificado.');
      return;
    }
    const ext = file.name.split('.').pop();
    const path = `tenants/${tenantId}/branding/${field}-${Date.now()}.${ext}`;
    const { error } = await supabase.storage
      .from('lauch-boxflix-assets')
      .upload(path, file, { upsert: true });

    if (error) {
      alert('Erro ao enviar imagem: ' + error.message);
      return;
    }

    const { data: urlData } = supabase.storage
      .from('lauch-boxflix-assets')
      .getPublicUrl(path);

    setSettings({ ...settings, [field]: urlData.publicUrl });
  };

  const handleUploadBanner = async (file: File, idx: number) => {
    if (!settings) return;
    const supabase = createClient();
    const tenantId = await getMyTenantId(supabase);
    if (!tenantId) {
      alert('Tenant não identificado.');
      return;
    }
    const ext = file.name.split('.').pop();
    const path = `tenants/${tenantId}/branding/banner-${idx + 1}-${Date.now()}.${ext}`;
    const { error } = await supabase.storage
      .from('lauch-boxflix-assets')
      .upload(path, file, { upsert: true });

    if (error) {
      alert('Erro ao enviar banner: ' + error.message);
      return;
    }

    const { data: urlData } = supabase.storage
      .from('lauch-boxflix-assets')
      .getPublicUrl(path);

    const next = [...(settings.banner_urls || ['', '', ''])];
    next[idx] = urlData.publicUrl;
    setSettings({ ...settings, banner_urls: next.filter((u) => u && u.trim() !== '') });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    setSavedMsg(false);
    const supabase = createClient();
    const { error } = await supabase
      .from('app_settings')
      .update({
        logo_url: settings.logo_url,
        background_url: settings.background_url,
        primary_color: settings.primary_color,
        welcome_message: settings.welcome_message,
        blocked_message: settings.blocked_message,
        offline_grace_hours: settings.offline_grace_hours,
        banner_urls: settings.banner_urls || [],
        banner_interval_seconds: settings.banner_interval_seconds || 8,
        payment_pix_key: settings.payment_pix_key || null,
        payment_link: settings.payment_link || null,
        payment_qr_url: settings.payment_qr_url || null,
        payment_mp_enabled: Boolean(settings.payment_mp_enabled),
      })
      .eq('id', settings.id);

    setSaving(false);
    if (error) alert('Erro ao salvar: ' + error.message);
    else setSavedMsg(true);
  };

  return (
    <AdminShell>
      <div className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight text-white">CONFIGURAÇÕES</h1>
        <p className="mt-1 text-sm text-zinc-400">
          Personalize a identidade visual e mensagens sincronizadas com os dispositivos.
        </p>
      </div>

      {loading || !settings ? (
        <div className="rounded-2xl border border-zinc-800 bg-[#141418] p-8 text-center text-zinc-400">
          Carregando configurações...
        </div>
      ) : (
        <form onSubmit={handleSave} className="space-y-6 rounded-2xl border border-zinc-800/80 bg-[#141418] p-6">
          <div className="grid gap-6 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium uppercase text-zinc-400">
                Logotipo da Plataforma
              </label>
              <p className="mb-2 text-[11px] text-zinc-500">
                Tamanho recomendado: 400 x 120 px (PNG transparente)
              </p>
              <div className="flex items-center gap-3">
                <input
                  type="text"
                  value={settings.logo_url || ''}
                  onChange={(e) => setSettings({ ...settings, logo_url: e.target.value })}
                  placeholder="https://..."
                  className="flex-1 rounded-xl border border-zinc-800 bg-[#0A0A0C] px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#E50914]"
                />
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-800 px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-zinc-700">
                  <Upload className="h-4 w-4" />
                  Enviar
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => e.target.files?.[0] && handleUpload(e.target.files[0], 'logo_url')}
                  />
                </label>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium uppercase text-zinc-400">
                Imagem de Fundo (TV Box)
              </label>
              <p className="mb-2 text-[11px] text-zinc-500">
                Tamanho recomendado: 1920 x 1080 px (Full HD 16:9, JPG ou PNG)
              </p>
              <div className="flex items-center gap-3">
                <input
                  type="text"
                  value={settings.background_url || ''}
                  onChange={(e) => setSettings({ ...settings, background_url: e.target.value })}
                  placeholder="https://..."
                  className="flex-1 rounded-xl border border-zinc-800 bg-[#0A0A0C] px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#E50914]"
                />
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-800 px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-zinc-700">
                  <Upload className="h-4 w-4" />
                  Enviar
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => e.target.files?.[0] && handleUpload(e.target.files[0], 'background_url')}
                  />
                </label>
              </div>
            </div>

            <div>
              <label className="mb-2 block text-xs font-medium uppercase text-zinc-400">
                Cor Principal
              </label>
              <div className="flex items-center gap-3">
                <input
                  type="color"
                  value={settings.primary_color}
                  onChange={(e) => setSettings({ ...settings, primary_color: e.target.value })}
                  className="h-10 w-14 cursor-pointer rounded-lg border border-zinc-800 bg-[#0A0A0C]"
                />
                <input
                  type="text"
                  value={settings.primary_color}
                  onChange={(e) => setSettings({ ...settings, primary_color: e.target.value })}
                  className="flex-1 rounded-xl border border-zinc-800 bg-[#0A0A0C] px-3.5 py-2.5 font-mono text-sm text-white outline-none focus:border-[#E50914]"
                />
              </div>
            </div>

            <div>
              <label className="mb-2 block text-xs font-medium uppercase text-zinc-400">
                Tolerância Offline (Horas)
              </label>
              <input
                type="number"
                min={1}
                max={168}
                value={settings.offline_grace_hours}
                onChange={(e) => setSettings({ ...settings, offline_grace_hours: Number(e.target.value) })}
                className="w-full rounded-xl border border-zinc-800 bg-[#0A0A0C] px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#E50914]"
              />
            </div>
          </div>

          <div>
            <label className="mb-2 block text-xs font-medium uppercase text-zinc-400">
              Mensagem de Boas-vindas
            </label>
            <textarea
              rows={2}
              value={settings.welcome_message}
              onChange={(e) => setSettings({ ...settings, welcome_message: e.target.value })}
              className="w-full rounded-xl border border-zinc-800 bg-[#0A0A0C] px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#E50914]"
            />
          </div>

          <div>
            <label className="mb-2 block text-xs font-medium uppercase text-zinc-400">
              Mensagem da Tela de Bloqueio
            </label>
            <textarea
              rows={3}
              value={settings.blocked_message}
              onChange={(e) => setSettings({ ...settings, blocked_message: e.target.value })}
              className="w-full rounded-xl border border-zinc-800 bg-[#0A0A0C] px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#E50914]"
            />
          </div>

          <div className="border-t border-zinc-800 pt-5">
            <h3 className="mb-1 text-sm font-semibold text-white">Banners Rotativos (até 3)</h3>
            <p className="mb-3 text-[11px] text-zinc-500">
              Tamanho recomendado: 1280 x 360 px ou 1600 x 450 px (formato horizontal, JPG ou PNG)
            </p>
            <div className="grid gap-3 md:grid-cols-3">
              {[0, 1, 2].map((idx) => (
                <div key={idx}>
                  <label className="mb-1 block text-xs text-zinc-400">Banner {idx + 1} (URL ou Upload)</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={(settings.banner_urls || [])[idx] || ''}
                      onChange={(e) => {
                        const next = [...(settings.banner_urls || ['', '', ''])];
                        next[idx] = e.target.value;
                        setSettings({ ...settings, banner_urls: next.filter((u) => u.trim() !== '') });
                      }}
                      placeholder="https://..."
                      className="min-w-0 flex-1 rounded-xl border border-zinc-800 bg-[#0A0A0C] px-3 py-2 text-sm text-white outline-none focus:border-[#E50914]"
                    />
                    <label className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-xl border border-zinc-700 bg-zinc-800 px-3 py-2 text-xs font-semibold text-white hover:bg-zinc-700">
                      <Upload className="h-3.5 w-3.5" />
                      Enviar
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => e.target.files?.[0] && handleUploadBanner(e.target.files[0], idx)}
                      />
                    </label>
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-3 max-w-xs">
              <label className="mb-1 block text-xs text-zinc-400">Intervalo de rotação (segundos)</label>
              <input
                type="number"
                min={3}
                max={60}
                value={settings.banner_interval_seconds || 8}
                onChange={(e) => setSettings({ ...settings, banner_interval_seconds: Number(e.target.value) })}
                className="w-full rounded-xl border border-zinc-800 bg-[#0A0A0C] px-3 py-2 text-sm text-white outline-none focus:border-[#E50914]"
              />
            </div>
          </div>

          <div className="border-t border-zinc-800 pt-5">
            <h3 className="mb-3 text-sm font-semibold text-white">Pagamentos (Preparação PIX / Mercado Pago)</h3>
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-zinc-400">Chave PIX Padrão</label>
                <input
                  type="text"
                  value={settings.payment_pix_key || ''}
                  onChange={(e) => setSettings({ ...settings, payment_pix_key: e.target.value })}
                  placeholder="CPF, CNPJ, E-mail ou Chave Aleatória"
                  className="w-full rounded-xl border border-zinc-800 bg-[#0A0A0C] px-3 py-2 text-sm text-white outline-none focus:border-[#E50914]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-zinc-400">Link de Pagamento</label>
                <input
                  type="url"
                  value={settings.payment_link || ''}
                  onChange={(e) => setSettings({ ...settings, payment_link: e.target.value })}
                  placeholder="https://..."
                  className="w-full rounded-xl border border-zinc-800 bg-[#0A0A0C] px-3 py-2 text-sm text-white outline-none focus:border-[#E50914]"
                />
              </div>
            </div>

            <div className="mt-4 rounded-xl border border-zinc-800 bg-[#0A0A0C] p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold uppercase text-zinc-300">
                    Mercado Pago (Access Token)
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      mpConfigured
                        ? 'bg-emerald-500/15 text-emerald-400'
                        : 'bg-zinc-800 text-zinc-400'
                    }`}
                  >
                    {mpConfigured ? 'Configurado' : 'Não configurado'}
                  </span>
                </div>
                <label className="flex items-center gap-2 text-xs text-zinc-300">
                  <input
                    type="checkbox"
                    checked={Boolean(settings.payment_mp_enabled)}
                    onChange={(e) =>
                      setSettings({ ...settings, payment_mp_enabled: e.target.checked })
                    }
                    className="rounded border-zinc-700 bg-[#141418] text-[#E50914]"
                  />
                  Habilitar integração
                </label>
              </div>
              <div className="flex flex-wrap gap-2">
                <input
                  type="password"
                  value={mpTokenInput}
                  onChange={(e) => setMpTokenInput(e.target.value)}
                  placeholder={
                    mpConfigured
                      ? '•••••••• (digite um novo token para substituir)'
                      : 'APP_USR-... (armazenado criptografado no backend)'
                  }
                  className="min-w-[240px] flex-1 rounded-xl border border-zinc-800 bg-[#141418] px-3 py-2 text-sm text-white outline-none focus:border-[#E50914]"
                />
                <button
                  type="button"
                  onClick={handleSaveMp}
                  disabled={mpSaving}
                  className="rounded-xl bg-zinc-800 px-4 py-2 text-xs font-semibold text-white hover:bg-zinc-700 disabled:opacity-50"
                >
                  {mpSaving ? 'Salvando...' : mpConfigured ? 'Atualizar MP' : 'Salvar Token MP'}
                </button>
                {mpConfigured && (
                  <button
                    type="button"
                    onClick={handleRemoveMp}
                    disabled={mpSaving}
                    className="rounded-xl bg-[#E50914]/20 px-4 py-2 text-xs font-semibold text-[#E50914] hover:bg-[#E50914]/30 disabled:opacity-50"
                  >
                    Remover Credencial
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between pt-2">
            {savedMsg ? (
              <span className="inline-flex items-center gap-1.5 text-sm text-emerald-400">
                <CheckCircle2 className="h-4 w-4" />
                Configurações salvas e prontas para sincronização.
              </span>
            ) : (
              <span />
            )}
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-[#E50914] px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-[#E50914]/25 hover:bg-[#F6121D] disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Salvando...' : 'Salvar Alterações'}
            </button>
          </div>
        </form>
      )}
    </AdminShell>
  );
}
