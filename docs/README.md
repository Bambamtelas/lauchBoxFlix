# LAUCH BOX FLIX — Documentação Técnica

Plataforma completa de gerenciamento, liberação e bloqueio de dispositivos Android TV e TV Box.

## 1. Estrutura do Projeto

- `/supabase` — Migrações PostgreSQL, políticas RLS, funções de negócio e Storage.
- `/web-admin` — Painel administrativo Web (Next.js + Tailwind CSS + Supabase Auth) e página pública `/download`.
- `/backend` — API REST segura em Node.js/Hono para comunicação com os dispositivos Android.
- `/android-app` — Aplicativo nativo Android TV / TV Box em Kotlin (Jetpack Compose).
- `/docs` — Documentação de implantação, provisionamento e geração de APK.

---

## 2. Configuração do Supabase

1. Crie um projeto no Supabase.
2. No **SQL Editor**, execute o arquivo `supabase/migrations/001_initial_schema.sql`.
3. Crie um usuário administrador em **Authentication > Users** e insira o registro correspondente na tabela `admin_profiles`:
   ```sql
   insert into public.admin_profiles (id, email, full_name, role)
   values ('UUID_DO_USUARIO_AUTH', 'admin@seudominio.com', 'Administrador', 'super_admin');
   ```

---

## 3. Variáveis de Ambiente e Execução

### Backend (`/backend`)
Copie `.env.example` para `.env` e preencha:
- `PORT=4000`
- `SUPABASE_URL=...`
- `SUPABASE_SERVICE_ROLE_KEY=...` (nunca expor no navegador ou no APK)
- `LICENSE_SIGNING_SECRET=...`

```bash
cd backend
npm install
npm run build
npm start
```

### Painel Web (`/web-admin`)
Copie `.env.local.example` para `.env.local` e preencha:
- `NEXT_PUBLIC_SUPABASE_URL=...`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY=...`
- `NEXT_PUBLIC_API_URL=https://sua-api.com`

```bash
cd web-admin
npm install
npm run build
npm start
```

---

## 4. Modos de Operação Android (Normal vs. Gerenciado)

### MODO NORMAL
- Aplicativo instalado convencionalmente via APK.
- O bloqueio atua dentro da interface Lounge do aplicativo, impedindo o acesso aos atalhos e exibindo a tela `ACESSO TEMPORARIAMENTE BLOQUEADO`.
- **Limitação:** Por segurança do Android, um APK convencional não pode impedir que o usuário pressione o botão Home do controle remoto para sair do aplicativo.

### MODO GERENCIADO (Device Owner + Lock Task Mode)
- Requer provisionamento prévio em dispositivo novo ou restaurado de fábrica (sem contas Google adicionadas):
  ```bash
  adb shell dpm set-device-owner com.lauchboxflix.app/.admin.LauchDeviceAdminReceiver
  ```
- O aplicativo passa a operar com `startLockTask()`, restringindo a saída indevida do ambiente gerenciado e permitindo gerenciamento avançado conforme as APIs oficiais do Android.

---

## 6. Hospedagem em VPS e Backup de Credenciais (Mercado Pago)
- Em VPS com disco persistente, mantenha `backend/.env` e `backend/.mp_secret.enc` fora do Git (`.gitignore` já configurado).
- **Importante:** Preserve sempre o mesmo `LICENSE_SIGNING_SECRET` ao migrar de servidor, pois ele é usado para descriptografar `.mp_secret.enc`.
- **Backup/Restauração:** Copie `backend/.mp_secret.enc` e `backend/.env` para um cofre seguro; para restaurar, basta colocá-los de volta na pasta `/backend` com permissão `0600`.

