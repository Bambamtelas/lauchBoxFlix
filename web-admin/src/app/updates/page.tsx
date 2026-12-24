'use client';

import { useEffect, useState } from 'react';
import { AdminShell } from '@/components/AdminShell';
import { createClient } from '@/lib/supabase/client';
import type { AppVersion } from '@/types/database';
import { Plus, Upload, PackageOpen, RefreshCw, Trash2 } from 'lucide-react';

export default function UpdatesPage() {
  const [versions, setVersions] = useState<AppVersion[]>([]);
  const [versionCode, setVersionCode] = useState('');
  const [versionName, setVersionName] = useState('');
  const [apkUrl, setApkUrl] = useState('');
  const [releaseNotes, setReleaseNotes] = useState('');
  const [isMandatory, setIsMandatory] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadVersions = async () => {
    const supabase = createClient();
    const { data } = await supabase
      .from('app_versions')
      .select('*')
      .order('version_code', { ascending: false });
    setVersions((data as AppVersion[]) || []);
  };

  useEffect(() => {
    loadVersions();
  }, []);

  const handleUploadApk = async (file: File) => {
    const supabase = createClient();
    const path = `apks/lauch-boxflix-${Date.now()}-${file.name}`;
    const { error } = await supabase.storage
      .from('lauch-boxflix-assets')
      .upload(path, file, { upsert: true });

    if (error) {
      alert('Erro ao enviar APK: ' + error.message);
      return;
    }
    const { data } = supabase.storage.from('lauch-boxflix-assets').getPublicUrl(path);
    setApkUrl(data.publicUrl);
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const supabase = createClient();
    const { error } = await supabase.from('app_versions').insert({
      version_code: Number(versionCode),
      version_name: versionName.trim(),
      apk_url: apkUrl.trim(),
      release_notes: releaseNotes.trim() || null,
      is_mandatory: isMandatory,
    });
    setSaving(false);
    if (error) {
      alert('Erro ao publicar versão: ' + error.message);
    } else {
      setVersionCode('');
      setVersionName('');
      setApkUrl('');
      setReleaseNotes('');
      setIsMandatory(false);
      loadVersions();
    }
  };

  const handleReplaceApk = async (version: AppVersion, file: File) => {
    setBusyId(version.id);
    setFeedback(null);
    try {
      const supabase = createClient();
      const path = `apks/lauch-boxflix-v${version.version_name}-${Date.now()}-${file.name}`;
      const { error: uploadError } = await supabase.storage
        .from('lauch-boxflix-assets')
        .upload(path, file, { upsert: true });

      if (uploadError) {
        setFeedback({ type: 'err', text: `Erro ao enviar APK: ${uploadError.message}` });
        return;
      }

      const { data: urlData } = supabase.storage.from('lauch-boxflix-assets').getPublicUrl(path);
      const { error: updateError } = await supabase
        .from('app_versions')
        .update({ apk_url: urlData.publicUrl })
        .eq('id', version.id);

      if (updateError) {
        setFeedback({ type: 'err', text: `Erro ao atualizar versão: ${updateError.message}` });
        return;
      }

      setFeedback({
        type: 'ok',
        text: `APK da versão v${version.version_name} (code ${version.version_code}) substituído com sucesso!`,
      });
      await loadVersions();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: `Falha inesperada: ${err instanceof Error ? err.message : String(err)}`,
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteVersion = async (version: AppVersion, isLatestActive: boolean) => {
    if (
      !window.confirm(
        `Tem certeza que deseja excluir a versão v${version.version_name} (code ${version.version_code})?`
      )
    ) {
      return;
    }
    if (
      isLatestActive &&
      !window.confirm(
        `ATENÇÃO: v${version.version_name} é a versão ATIVA mais recente! Confirma novamente a exclusão?`
      )
    ) {
      return;
    }

    setBusyId(version.id);
    const supabase = createClient();

    // Check if any other version shares the same apk_url
    const sharedCount = versions.filter(
      (v) => v.id !== version.id && v.apk_url === version.apk_url
    ).length;

    const { error } = await supabase.from('app_versions').delete().eq('id', version.id);
    if (error) {
      alert('Erro ao excluir versão: ' + error.message);
      setBusyId(null);
      return;
    }

    // Safely remove from Storage only if not shared by another version
    if (sharedCount === 0 && version.apk_url.includes('/lauch-boxflix-assets/')) {
      const storagePath = version.apk_url.split('/lauch-boxflix-assets/')[1]?.split('?')[0];
      if (storagePath) {
        await supabase.storage.from('lauch-boxflix-assets').remove([decodeURIComponent(storagePath)]);
      }
    }

    setBusyId(null);
    loadVersions();
  };

  return (
    <AdminShell>
      <div className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight text-white">CENTRAL DE VERSÕES APK</h1>
        <p className="mt-1 text-sm text-zinc-400">
          Publique novas versões do aplicativo Android TV e acompanhe atualizações.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <form
          onSubmit={handlePublish}
          className="space-y-4 rounded-2xl border border-zinc-800/80 bg-[#141418] p-6 lg:col-span-1"
        >
          <h2 className="flex items-center gap-2 text-base font-semibold text-white">
            <Plus className="h-4 w-4 text-[#E50914]" />
            Publicar Nova Versão
          </h2>

          <div>
            <label className="mb-1 block text-xs uppercase text-zinc-400">Version Code (inteiro)</label>
            <input
              type="number"
              required
              value={versionCode}
              onChange={(e) => setVersionCode(e.target.value)}
              placeholder="Ex: 2"
              className="w-full rounded-xl border border-zinc-800 bg-[#0A0A0C] px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#E50914]"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs uppercase text-zinc-400">Version Name</label>
            <input
              type="text"
              required
              value={versionName}
              onChange={(e) => setVersionName(e.target.value)}
              placeholder="Ex: 1.1.0"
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
                <input
                  type="file"
                  accept=".apk"
                  className="hidden"
                  onChange={(e) => e.target.files?.[0] && handleUploadApk(e.target.files[0])}
                />
              </label>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs uppercase text-zinc-400">Notas da Versão</label>
            <textarea
              rows={3}
              value={releaseNotes}
              onChange={(e) => setReleaseNotes(e.target.value)}
              placeholder="Melhorias de desempenho e correções..."
              className="w-full rounded-xl border border-zinc-800 bg-[#0A0A0C] px-3.5 py-2 text-sm text-white outline-none focus:border-[#E50914]"
            />
          </div>

          <label className="flex items-center gap-2 text-sm text-zinc-300">
            <input
              type="checkbox"
              checked={isMandatory}
              onChange={(e) => setIsMandatory(e.target.checked)}
              className="rounded border-zinc-700 bg-[#0A0A0C] text-[#E50914]"
            />
            Atualização obrigatória
          </label>

          <button
            type="submit"
            disabled={saving}
            className="w-full rounded-xl bg-[#E50914] py-2.5 text-sm font-semibold text-white hover:bg-[#F6121D] disabled:opacity-50"
          >
            {saving ? 'Publicando...' : 'Publicar Versão'}
          </button>
        </form>

        <div className="rounded-2xl border border-zinc-800/80 bg-[#141418] p-6 lg:col-span-2">
          <h2 className="mb-4 flex items-center gap-2 text-base font-semibold text-white">
            <PackageOpen className="h-4 w-4 text-[#E50914]" />
            Histórico de Versões
          </h2>
          {feedback && (
            <div
              className={`mb-4 rounded-xl border px-4 py-3 text-xs font-semibold ${
                feedback.type === 'ok'
                  ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-400'
                  : 'border-[#E50914]/30 bg-[#E50914]/15 text-[#E50914]'
              }`}
            >
              {feedback.text}
            </div>
          )}
          {versions.length === 0 ? (
            <p className="py-8 text-center text-sm text-zinc-500">Nenhuma versão publicada ainda.</p>
          ) : (
            <div className="space-y-3">
              {versions.map((v, idx) => {
                const isLatestActive = idx === 0 && v.is_active;
                return (
                  <div
                    key={v.id}
                    className="flex flex-col justify-between gap-3 rounded-xl border border-zinc-800 bg-[#0A0A0C] p-4 sm:flex-row sm:items-center"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-white">v{v.version_name}</span>
                        <span className="rounded bg-zinc-800 px-2 py-0.5 font-mono text-xs text-zinc-400">
                          code {v.version_code}
                        </span>
                        {v.is_mandatory && (
                          <span className="rounded bg-[#E50914]/20 px-2 py-0.5 text-xs font-semibold text-[#E50914]">
                            Obrigatória
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-zinc-400">{v.release_notes || 'Sem notas.'}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={v.apk_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center justify-center rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-zinc-800"
                      >
                        Baixar APK
                      </a>
                      <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-sky-600/20 px-3 py-1.5 text-xs font-semibold text-sky-400 hover:bg-sky-600/30">
                        <RefreshCw className={`h-3.5 w-3.5 ${busyId === v.id ? 'animate-spin' : ''}`} />
                        Substituir APK
                        <input
                          type="file"
                          accept=".apk"
                          disabled={busyId === v.id}
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = '';
                            if (f) handleReplaceApk(v, f);
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        disabled={busyId === v.id}
                        onClick={() => handleDeleteVersion(v, isLatestActive)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#E50914]/20 px-3 py-1.5 text-xs font-semibold text-[#E50914] hover:bg-[#E50914]/30 disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Excluir
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </AdminShell>
  );
}
