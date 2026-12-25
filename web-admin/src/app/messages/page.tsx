'use client';

import { useEffect, useState } from 'react';
import { AdminShell } from '@/components/AdminShell';
import { createClient } from '@/lib/supabase/client';
import { getMyTenantId } from '@/lib/supabase/tenant';
import type { Device } from '@/types/database';
import { MessageSquare, Send, PowerOff } from 'lucide-react';

interface DeviceMessage {
  id: string;
  title: string;
  body: string;
  target_type: 'ALL' | 'DEVICE';
  device_id: string | null;
  duration_seconds: number;
  display_mode?: 'ONCE' | 'CONTINUOUS';
  is_active: boolean;
  created_at: string;
}

export default function MessagesPage() {
  const [messages, setMessages] = useState<DeviceMessage[]>([]);
  const [devices, setDevices] = useState<Device[]>([]);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [targetType, setTargetType] = useState<'ALL' | 'DEVICE'>('ALL');
  const [deviceId, setDeviceId] = useState('');
  const [duration, setDuration] = useState(20);
  const [displayMode, setDisplayMode] = useState<'ONCE' | 'CONTINUOUS'>('ONCE');
  const [sending, setSending] = useState(false);

  const loadData = async () => {
    const supabase = createClient();
    const [{ data: msgs }, { data: devs }] = await Promise.all([
      supabase.from('device_messages').select('*').order('created_at', { ascending: false }),
      supabase.from('devices').select('id, device_name, device_code').order('device_name'),
    ]);
    setMessages((msgs as DeviceMessage[]) || []);
    setDevices((devs as Device[]) || []);
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    const supabase = createClient();
    const tenantId = await getMyTenantId(supabase);
    if (!tenantId) {
      setSending(false);
      alert('Tenant não identificado.');
      return;
    }
    const { error } = await supabase.from('device_messages').insert({
      tenant_id: tenantId,
      title: title.trim(),
      body: body.trim(),
      target_type: targetType,
      device_id: targetType === 'DEVICE' ? deviceId : null,
      duration_seconds: duration,
      display_mode: displayMode,
      is_active: true,
    });
    setSending(false);
    if (error) {
      alert('Erro ao enviar mensagem: ' + error.message);
    } else {
      setTitle('');
      setBody('');
      loadData();
    }
  };

  const handleDeactivate = async (id: string) => {
    const supabase = createClient();
    await supabase.from('device_messages').update({ is_active: false }).eq('id', id);
    loadData();
  };

  return (
    <AdminShell>
      <div className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight text-white">MENSAGENS E COMUNICADOS</h1>
        <p className="mt-1 text-sm text-zinc-400">
          Envie comunicados em tempo real para todas as TV Boxes ou para um aparelho específico.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <form
          onSubmit={handleSend}
          className="space-y-4 rounded-2xl border border-zinc-800/80 bg-[#141418] p-6 lg:col-span-1"
        >
          <h2 className="flex items-center gap-2 text-base font-semibold text-white">
            <Send className="h-4 w-4 text-[#E50914]" />
            Novo Comunicado
          </h2>

          <div>
            <label className="mb-1 block text-xs uppercase text-zinc-400">Título</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex: Aviso de Manutenção"
              className="w-full rounded-xl border border-zinc-800 bg-[#0A0A0C] px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#E50914]"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs uppercase text-zinc-400">Mensagem</label>
            <textarea
              rows={3}
              required
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Digite o comunicado que aparecerá na tela..."
              className="w-full rounded-xl border border-zinc-800 bg-[#0A0A0C] px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#E50914]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs uppercase text-zinc-400">Destino</label>
              <select
                value={targetType}
                onChange={(e) => setTargetType(e.target.value as 'ALL' | 'DEVICE')}
                className="w-full rounded-xl border border-zinc-800 bg-[#0A0A0C] px-3 py-2.5 text-sm text-white outline-none focus:border-[#E50914]"
              >
                <option value="ALL">Todos</option>
                <option value="DEVICE">Específico</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs uppercase text-zinc-400">Duração (seg)</label>
              <input
                type="number"
                min={5}
                max={120}
                value={duration}
                onChange={(e) => setDuration(Number(e.target.value))}
                className="w-full rounded-xl border border-zinc-800 bg-[#0A0A0C] px-3 py-2.5 text-sm text-white outline-none focus:border-[#E50914]"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs uppercase text-zinc-400">Modo de Exibição</label>
            <select
              value={displayMode}
              onChange={(e) => setDisplayMode(e.target.value as 'ONCE' | 'CONTINUOUS')}
              className="w-full rounded-xl border border-zinc-800 bg-[#0A0A0C] px-3 py-2.5 text-sm text-white outline-none focus:border-[#E50914]"
            >
              <option value="ONCE">EXIBIR UMA ÚNICA VEZ</option>
              <option value="CONTINUOUS">SEMPRE EXIBIR</option>
            </select>
          </div>

          {targetType === 'DEVICE' && (
            <div>
              <label className="mb-1 block text-xs uppercase text-zinc-400">Dispositivo</label>
              <select
                required
                value={deviceId}
                onChange={(e) => setDeviceId(e.target.value)}
                className="w-full rounded-xl border border-zinc-800 bg-[#0A0A0C] px-3 py-2.5 text-sm text-white outline-none focus:border-[#E50914]"
              >
                <option value="">Selecione...</option>
                {devices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.device_name} ({d.device_code})
                  </option>
                ))}
              </select>
            </div>
          )}

          <button
            type="submit"
            disabled={sending}
            className="w-full rounded-xl bg-[#E50914] py-2.5 text-sm font-semibold text-white hover:bg-[#F6121D] disabled:opacity-50"
          >
            {sending ? 'Enviando...' : 'Enviar Comunicado'}
          </button>
        </form>

        <div className="rounded-2xl border border-zinc-800/80 bg-[#141418] p-6 lg:col-span-2">
          <h2 className="mb-4 flex items-center gap-2 text-base font-semibold text-white">
            <MessageSquare className="h-4 w-4 text-[#E50914]" />
            Histórico de Mensagens
          </h2>
          {messages.length === 0 ? (
            <p className="py-8 text-center text-sm text-zinc-500">Nenhuma mensagem enviada ainda.</p>
          ) : (
            <div className="space-y-3">
              {messages.map((m) => (
                <div
                  key={m.id}
                  className="flex items-start justify-between gap-4 rounded-xl border border-zinc-800 bg-[#0A0A0C] p-4"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-white">{m.title}</span>
                      <span
                        className={`rounded px-2 py-0.5 text-xs font-semibold ${
                          m.is_active
                            ? 'bg-emerald-500/15 text-emerald-400'
                            : 'bg-zinc-800 text-zinc-400'
                        }`}
                      >
                        {m.is_active ? 'Ativa' : 'Desativada'}
                      </span>
                      <span className="text-xs text-zinc-500">{m.duration_seconds}s</span>
                      <span className="rounded bg-zinc-800 px-2 py-0.5 text-[11px] text-zinc-300">
                        {m.display_mode === 'CONTINUOUS' ? 'Sempre exibir' : 'Única vez'}
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-zinc-300">{m.body}</p>
                  </div>
                  {m.is_active && (
                    <button
                      onClick={() => handleDeactivate(m.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 px-2.5 py-1 text-xs text-zinc-300 hover:bg-zinc-800"
                    >
                      <PowerOff className="h-3.5 w-3.5" />
                      Desativar
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </AdminShell>
  );
}
