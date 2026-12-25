'use client';

import { useEffect, useState } from 'react';
import { AdminShell } from '@/components/AdminShell';
import { createClient } from '@/lib/supabase/client';
import { getMyTenantId } from '@/lib/supabase/tenant';
import { Store, Plus, Trash2, Upload } from 'lucide-react';

interface StoreApp {
  id: string;
  name: string;
  package_name: string | null;
  apk_url: string;
  description: string | null;
  is_active: boolean;
}

export default function StorePage() {
  const [apps, setApps] = useState<StoreApp[]>([]);
  const [name, setName] = useState('');
  const [apkUrl, setApkUrl] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  const loadApps = async () => {
    const supabase = createClient();
    const { data } = await supabase.from('store_apps').select('*').order('created_at', { ascending: false });
    setApps((data as StoreApp[]) || []);
  };

  useEffect(() => {
    loadApps();
  }, []);

  const handleUploadApk = async (file: File) => {
    const supabase = createClient();
    const tenantId = await getMyTenantId(supabase);
    if (!tenantId) {
      alert('Tenant não identificado.');
      return;
    }
    const path = `tenants/${tenantId}/store/${Date.now()}-${file.name}`;
    const { error } = await supabase.storage.from('lauch-boxflix-assets').upload(path, file, { upsert: true });
    if (error) {
      alert('Erro ao enviar APK: ' + error.message);
      return;
    }
    const { data } = supabase.storage.from('lauch-boxflix-assets').getPublicUrl(path);
    setApkUrl(data.publicUrl);
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const supabase = createClient();
    const tenantId = await getMyTenantId(supabase);
    if (!tenantId) {
      setSaving(false);
      alert('Tenant não identificado.');
      return;
    }
    const { error } = await supabase.from('store_apps').insert({
      tenant_id: tenantId,
      name: name.trim(),
      apk_url: apkUrl.trim(),
      description: description.trim() || null,
      is_active: true,
    });
    setSaving(false);
    if (error) alert('Erro: ' + error.message);
    else {
      setName('');
      setApkUrl('');
      setDescription('');
      loadApps();
    }
  };

  const handleDelete = async (id: string) => {
    const supabase = createClient();
    await supabase.from('store_apps').delete().eq('id', id);
    loadApps();
  };

  return (
    <AdminShell>
      <div className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight text-white">APLICATIVOS BOX FLIX</h1>
        <p className="mt-1 text-sm text-zinc-400">
          Adicione ou remova APKs disponíveis para instalação direta na TV Box.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <form onSubmit={handleAdd} className="space-y-4 rounded-2xl border border-zinc-800/80 bg-[#141418] p-6 lg:col-span-1">
          <h2 className="flex items-center gap-2 text-base font-semibold text-white">
            <Plus className="h-4 w-4 text-[#E50914]" />
            Adicionar Aplicativo
          </h2>
          <div>
            <label className="mb-1 block text-xs uppercase text-zinc-400">Nome do Aplicativo</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex: UniTV"
              className="w-full rounded-xl border border-zinc-800 bg-[#0A0A0C] px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#E50914]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs uppercase text-zinc-400">Arquivo APK ou URL</label>
            <div className="flex gap-2">
              <input
                type="url"
                required
                value={apkUrl}
                onChange={(e) => setApkUrl(e.target.value)}
                placeholder="https://..."
                className="flex-1 rounded-xl border border-zinc-800 bg-[#0A0A0C] px-3 py-2 text-sm text-white outline-none focus:border-[#E50914]"
              />
              <label className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-zinc-700 bg-zinc-800 px-3 py-2 text-xs font-semibold text-white hover:bg-zinc-700">
                <Upload className="h-3.5 w-3.5" />
                APK
                <input type="file" accept=".apk" className="hidden" onChange={(e) => e.target.files?.[0] && handleUploadApk(e.target.files[0])} />
              </label>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs uppercase text-zinc-400">Descrição (opcional)</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Versão mais recente"
              className="w-full rounded-xl border border-zinc-800 bg-[#0A0A0C] px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#E50914]"
            />
          </div>
          <button
            type="submit"
            disabled={saving}
            className="w-full rounded-xl bg-[#E50914] py-2.5 text-sm font-semibold text-white hover:bg-[#F6121D] disabled:opacity-50"
          >
            {saving ? 'Salvando...' : 'Adicionar na Loja'}
          </button>
        </form>

        <div className="rounded-2xl border border-zinc-800/80 bg-[#141418] p-6 lg:col-span-2">
          <h2 className="mb-4 flex items-center gap-2 text-base font-semibold text-white">
            <Store className="h-4 w-4 text-[#E50914]" />
            APKs Publicados
          </h2>
          {apps.length === 0 ? (
            <p className="py-8 text-center text-sm text-zinc-500">Nenhum aplicativo publicado ainda.</p>
          ) : (
            <div className="space-y-3">
              {apps.map((a) => (
                <div key={a.id} className="flex items-center justify-between rounded-xl border border-zinc-800 bg-[#0A0A0C] p-4">
                  <div>
                    <div className="font-semibold text-white">{a.name}</div>
                    <div className="text-xs text-zinc-400">{a.description || a.apk_url}</div>
                  </div>
                  <button
                    onClick={() => handleDelete(a.id)}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#E50914]/20 px-3 py-1.5 text-xs font-semibold text-[#E50914] hover:bg-[#E50914]/30"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Remover
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </AdminShell>
  );
}
