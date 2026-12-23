import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'LAUCH BOX FLIX — Painel Administrativo',
  description: 'Plataforma de gerenciamento, liberação e bloqueio de dispositivos Android TV e TV Box.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR" className="dark">
      <body className="min-h-screen bg-[#0A0A0C] text-white antialiased selection:bg-[#E50914] selection:text-white">
        {children}
      </body>
    </html>
  );
}
