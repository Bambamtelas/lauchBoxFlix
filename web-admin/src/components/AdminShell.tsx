'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import {
  LayoutDashboard,
  Tv,
  Settings,
  Download,
  LogOut,
  Menu,
  X,
  PackageOpen,
  MessageSquare,
  Store,
  Crown,
  Clock,
  MessageCircle,
} from 'lucide-react';

interface TenantStatus {
  id: string;
  name: string;
  is_master: boolean;
  plan_type: 'TRIAL' | 'LIFETIME' | 'BLOCKED';
  trial_ends_at: string | null;
  max_devices: number;
  is_active: boolean;
}

export function AdminShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [role, setRole] = useState<string>('tenant_admin');
  const [tenant, setTenant] = useState<TenantStatus | null>(null);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [remainingText, setRemainingText] = useState('');
  const [isExpired, setIsExpired] = useState(false);

  const apiBase = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

  useEffect(() => {
    const loadStatus = async () => {
      const supabase = createClient();
      const { data: sessionData } = await supabase.auth.getSession();
      const jwt = sessionData.session?.access_token;
      if (!jwt) return;

      try {
        const res = await fetch(`${apiBase}/admin/tenant-status`, {
          headers: { Authorization: `Bearer ${jwt}` },
        });
        if (res.ok) {
          const json = await res.json();
          setRole(json.role || 'tenant_admin');
          setTenant(json.tenant || null);
          if (json.server_time) {
            setServerOffsetMs(new Date(json.server_time).getTime() - Date.now());
          }
        }
      } catch {
        // Offline fallback
      }
    };
    loadStatus();
  }, [apiBase]);

  useEffect(() => {
    if (!tenant || tenant.is_master || tenant.plan_type === 'LIFETIME') {
      setIsExpired(false);
      return;
    }
    if (tenant.plan_type === 'BLOCKED' || !tenant.is_active) {
      setIsExpired(true);
      return;
    }
    const updateTimer = () => {
      if (!tenant.trial_ends_at) return;
      const serverNow = Date.now() + serverOffsetMs;
      const diff = new Date(tenant.trial_ends_at).getTime() - serverNow;
      if (diff <= 0) {
        setIsExpired(true);
        setRemainingText('00h 00m 00s');
      } else {
        setIsExpired(false);
        const h = Math.floor(diff / 3600000);
        const m = Math.floor((diff % 3600000) / 60000);
        const s = Math.floor((diff % 60000) / 1000);
        setRemainingText(
          `${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`
        );
      }
    };
    updateTimer();
    const id = setInterval(updateTimer, 1000);
    return () => clearInterval(id);
  }, [tenant, serverOffsetMs]);

  const isMaster = role === 'super_admin';

  const navItems = [
    { href: '/', label: 'Dashboard', icon: LayoutDashboard },
    { href: '/devices', label: 'Dispositivos', icon: Tv },
    { href: '/messages', label: 'Mensagens', icon: MessageSquare },
    { href: '/store', label: 'Loja Box Flix', icon: Store },
    ...(isMaster
      ? [
          { href: '/updates', label: 'Versões APK', icon: PackageOpen },
          { href: '/master', label: 'Painel Master', icon: Crown },
        ]
      : []),
    { href: '/settings', label: 'Configurações', icon: Settings },
    { href: '/download', label: 'Página de Download', icon: Download },
  ];

  const handleLogout = async () => {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push('/login');
    router.refresh();
  };

  const whatsappUrl =
    'https://wa.me/5585996079396?text=Ol%C3%A1!%20Meu%20teste%20do%20LAUCH%20BOX%20FLIX%20terminou.%20Gostaria%20de%20solicitar%20a%20ativa%C3%A7%C3%A3o%20vital%C3%ADcia.';

  if (isExpired) {
    return (
      <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#0A0A0C] px-4 text-white">
        <div className="pointer-events-none absolute -top-40 left-1/2 h-96 w-96 -translate-x-1/2 rounded-full bg-[#E50914]/20 blur-[140px]" />
        <div className="relative z-10 w-full max-w-md rounded-2xl border border-[#E50914]/50 bg-[#141418] p-8 text-center shadow-2xl">
          <img src="/logo.png" alt="LAUCH BOX FLIX" className="mx-auto mb-5 h-16 w-auto object-contain" />
          <div className="mb-3 inline-flex rounded-full border border-[#E50914]/40 bg-[#E50914]/15 px-3 py-1 text-xs font-bold uppercase tracking-wider text-[#E50914]">
            Teste Encerrado
          </div>
          <h1 className="text-xl font-bold text-white">Seu período gratuito de 8 horas terminou</h1>
          <p className="mt-2 text-sm text-zinc-400">
            Todos os seus dados e dispositivos foram preservados. Entre em contato pelo WhatsApp para solicitar a ativação vitalícia da sua conta.
          </p>
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noreferrer"
            className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-bold text-white shadow-lg transition hover:bg-emerald-500"
          >
            <MessageCircle className="h-4 w-4" />
            Ativar pelo WhatsApp (85 99607-9396)
          </a>
          <button
            onClick={handleLogout}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-zinc-800 bg-[#0A0A0C] py-2.5 text-sm font-medium text-zinc-400 transition hover:bg-zinc-800 hover:text-white"
          >
            <LogOut className="h-4 w-4" />
            Sair da Conta
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-[#0A0A0C] text-white">
      {/* Mobile Header */}
      <div className="fixed left-0 right-0 top-0 z-40 flex h-16 items-center justify-between border-b border-zinc-800/80 bg-[#141418]/95 px-4 backdrop-blur-md lg:hidden">
        <Link href="/" className="flex items-center gap-2.5">
          <img src="/logo.png" alt="LAUCH BOX FLIX" className="h-9 w-auto object-contain" />
        </Link>
        <button
          onClick={() => setMobileOpen(!mobileOpen)}
          className="rounded-lg p-2 text-zinc-400 hover:bg-zinc-800 hover:text-white"
          aria-label="Menu"
        >
          {mobileOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
        </button>
      </div>

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-zinc-800/80 bg-[#141418] transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-20 items-center justify-center border-b border-zinc-800/80 px-4">
          <img src="/logo.png" alt="LAUCH BOX FLIX" className="h-14 w-auto object-contain" />
        </div>

        <nav className="flex-1 space-y-1.5 p-4">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                  active
                    ? 'bg-[#E50914] text-white shadow-md shadow-[#E50914]/20'
                    : 'text-zinc-400 hover:bg-zinc-800/70 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-zinc-800/80 p-4">
          <button
            onClick={handleLogout}
            className="flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium text-zinc-400 transition hover:bg-red-500/10 hover:text-red-400"
          >
            <LogOut className="h-4 w-4" />
            Sair do Painel
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 pt-16 lg:pt-0">
        {tenant && !tenant.is_master && tenant.plan_type === 'TRIAL' && !isExpired && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-500/10 px-6 py-2.5 text-xs text-amber-300">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4" />
              <span>
                <strong>Período de Teste (8h):</strong> restante <strong>{remainingText}</strong> • Limite: até{' '}
                <strong>{tenant.max_devices}</strong> TV Boxes
              </span>
            </div>
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1 font-semibold text-white hover:bg-emerald-500"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              Ativar Vitalício
            </a>
          </div>
        )}

        {isExpired && (
          <div className="flex flex-col items-center justify-between gap-3 border-b border-[#E50914]/40 bg-[#E50914]/15 px-6 py-4 text-sm text-white sm:flex-row">
            <div>
              <strong className="text-[#E50914]">TESTE ENCERRADO:</strong> Seu período gratuito de 8 horas terminou. Seus dados foram preservados, mas as alterações estão bloqueadas.
            </div>
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500"
            >
              <MessageCircle className="h-4 w-4" />
              Ativar pelo WhatsApp (85 99607-9396)
            </a>
          </div>
        )}

        <div className="mx-auto max-w-7xl p-4 sm:p-6 lg:p-8">{children}</div>
      </main>
    </div>
  );
}
