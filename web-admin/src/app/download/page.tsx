'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import type { AppVersion } from '@/types/database';
import { Tv, Download, ShieldCheck, Smartphone, X } from 'lucide-react';

export default function PublicDownloadPage() {
  const [latest, setLatest] = useState<AppVersion | null>(null);

  useEffect(() => {
    const load = async () => {
      const supabase = createClient();
      const { data } = await supabase
        .from('app_versions')
        .select('*')
        .eq('is_active', true)
        .order('version_code', { ascending: false })
        .limit(1)
        .single();
      if (data) setLatest(data as AppVersion);
    };
    load();
  }, []);

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-[#0A0A0C] px-4 py-16 text-white">
      <div className="pointer-events-none absolute -top-40 left-1/2 h-96 w-96 -translate-x-1/2 rounded-full bg-[#E50914]/20 blur-[150px]" />

      <div className="relative z-10 w-full max-w-2xl rounded-3xl border border-zinc-800/80 bg-[#141418]/95 p-8 text-center shadow-2xl sm:p-12">
        <Link
          href="/"
          title="Voltar ao Painel"
          className="absolute right-5 top-5 rounded-xl border border-zinc-800 bg-[#0A0A0C] p-2 text-zinc-400 transition hover:border-zinc-700 hover:text-white"
        >
          <X className="h-5 w-5" />
        </Link>
        <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-[#E50914] shadow-lg shadow-[#E50914]/30">
          <Tv className="h-8 w-8 text-white" />
        </div>

        <h1 className="text-3xl font-black tracking-wider sm:text-4xl">
          LAUCH <span className="text-[#E50914]">BOX FLIX</span>
        </h1>
        <p className="mt-3 text-sm text-zinc-400 sm:text-base">
          Aplicativo oficial para Android TV e TV Box. Baixe o APK abaixo para instalar no seu dispositivo.
        </p>

        <div className="mt-8">
          {latest ? (
            <a
              href={latest.apk_url}
              className="inline-flex items-center gap-3 rounded-2xl bg-[#E50914] px-8 py-4 text-base font-bold text-white shadow-xl shadow-[#E50914]/30 transition hover:bg-[#F6121D]"
            >
              <Download className="h-5 w-5" />
              Baixar APK v{latest.version_name}
            </a>
          ) : (
            <div className="inline-flex items-center gap-2 rounded-2xl border border-zinc-800 bg-[#0A0A0C] px-6 py-4 text-sm text-zinc-400">
              Nenhuma versão APK publicada no momento. Publique no painel administrativo.
            </div>
          )}
        </div>

        <div className="mt-10 grid gap-4 text-left sm:grid-cols-2">
          <div className="rounded-2xl border border-zinc-800/80 bg-[#0A0A0C] p-4">
            <div className="mb-1.5 flex items-center gap-2 text-sm font-semibold text-white">
              <Smartphone className="h-4 w-4 text-[#E50914]" />
              1. Instale o APK
            </div>
            <p className="text-xs text-zinc-400">
              Ative &quot;Fontes desconhecidas&quot; nas configurações da sua TV Box e abra o arquivo baixado.
            </p>
          </div>
          <div className="rounded-2xl border border-zinc-800/80 bg-[#0A0A0C] p-4">
            <div className="mb-1.5 flex items-center gap-2 text-sm font-semibold text-white">
              <ShieldCheck className="h-4 w-4 text-[#E50914]" />
              2. Ative o Dispositivo
            </div>
            <p className="text-xs text-zinc-400">
              Informe o código de ativação fornecido pelo administrador para liberar o acesso.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
