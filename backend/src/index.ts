import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { createClient } from '@supabase/supabase-js';

const PORT = Number(process.env.PORT || 4000);
const SUPABASE_URL = process.env.SUPABASE_URL!;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY!;
const LICENSE_SIGNING_SECRET = process.env.LICENSE_SIGNING_SECRET;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !LICENSE_SIGNING_SECRET) {
  console.error('Missing SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, or LICENSE_SIGNING_SECRET');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function signLicensePayload(payload: Record<string, unknown>): string {
  const data = JSON.stringify(payload);
  return crypto.createHmac('sha256', LICENSE_SIGNING_SECRET!).update(data).digest('hex');
}

const MP_SECRET_FILE = path.join(process.cwd(), '.mp_secret.enc');

function getMasterKey(): Buffer {
  return crypto.scryptSync(LICENSE_SIGNING_SECRET!, 'lauch-boxflix-mp-salt', 32);
}

function saveEncryptedMpToken(token: string) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getMasterKey(), iv);
  const encrypted = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  const tmpFile = `${MP_SECRET_FILE}.tmp`;
  fs.writeFileSync(
    tmpFile,
    JSON.stringify({
      iv: iv.toString('hex'),
      tag: tag.toString('hex'),
      data: encrypted.toString('hex'),
    }),
    { mode: 0o600 }
  );
  fs.renameSync(tmpFile, MP_SECRET_FILE);
}

function loadEncryptedMpToken(): string | null {
  if (!fs.existsSync(MP_SECRET_FILE)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(MP_SECRET_FILE, 'utf8'));
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      getMasterKey(),
      Buffer.from(raw.iv, 'hex')
    );
    decipher.setAuthTag(Buffer.from(raw.tag, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(raw.data, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

function isMpTokenConfigured(): boolean {
  return fs.existsSync(MP_SECRET_FILE);
}

async function authenticateAdmin(authHeader: string | undefined) {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const jwt = authHeader.slice(7).trim();
  if (!jwt) return null;

  const { data: userData, error } = await supabase.auth.getUser(jwt);
  if (error || !userData.user) return null;

  const { data: profile } = await supabase
    .from('admin_profiles')
    .select('id, role, tenant_id, is_active')
    .eq('id', userData.user.id)
    .single();

  if (!profile || !profile.is_active) return null;
  return { user: userData.user, profile };
}

async function authenticateDevice(authHeader: string | undefined) {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;

  const tokenHash = sha256(token);
  const { data: device, error } = await supabase
    .from('devices')
    .select('*')
    .eq('device_token_hash', tokenHash)
    .single();

  if (error || !device || device.activation_status !== 'ACTIVATED') return null;
  return device;
}

const app = new Hono();
app.use('*', cors());

app.get('/health', (c) => c.json({ ok: true, service: 'lauch-boxflix-backend' }));

// 1. POST /device/register
app.post('/device/register', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const hardwareId = String(body.hardware_id || '').trim();
  const deviceName = String(body.device_name || 'Android TV').trim();
  const appVersion = String(body.app_version || '1.0.0').trim();

  if (!hardwareId) {
    return c.json({ error: 'hardware_id is required' }, 400);
  }

  const { data: existing } = await supabase
    .from('devices')
    .select('id, device_code, activation_status, license_status, expiration_date')
    .eq('hardware_id', hardwareId)
    .single();

  if (existing) {
    await supabase
      .from('devices')
      .update({ app_version: appVersion, last_seen_at: new Date().toISOString() })
      .eq('id', existing.id);

    return c.json({
      registered: true,
      device_code: existing.device_code,
      activation_status: existing.activation_status,
      license_status: existing.license_status,
    });
  }

  // Device not pre-registered by admin: create a PENDING entry requiring admin activation_code
  const deviceCode = `LBF-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const { data: created, error } = await supabase
    .from('devices')
    .insert({
      device_code: deviceCode,
      hardware_id: hardwareId,
      device_name: deviceName,
      app_version: appVersion,
      activation_status: 'PENDING',
      license_status: 'PENDING',
      last_seen_at: new Date().toISOString(),
    })
    .select('id, device_code, activation_status, license_status')
    .single();

  if (error) return c.json({ error: error.message }, 500);
  return c.json({ registered: true, ...created }, 201);
});

// 2. POST /device/activate
app.post('/device/activate', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const activationCode = String(body.activation_code || '').trim().toUpperCase();
  const hardwareId = String(body.hardware_id || '').trim();
  const appVersion = String(body.app_version || '1.0.0').trim();

  if (!activationCode || !hardwareId) {
    return c.json({ error: 'activation_code and hardware_id are required' }, 400);
  }

  const { data: device, error } = await supabase
    .from('devices')
    .select('*')
    .eq('activation_code', activationCode)
    .single();

  if (error || !device) {
    return c.json({ error: 'Código de ativação inválido ou não encontrado.' }, 404);
  }

  if (device.activation_status === 'REVOKED') {
    return c.json({ error: 'Este dispositivo foi revogado pelo administrador.' }, 403);
  }

  if (device.hardware_id && device.hardware_id !== hardwareId) {
    return c.json({ error: 'Código já vinculado a outro aparelho.' }, 409);
  }

  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = sha256(rawToken);

  const { data: updated, error: updateError } = await supabase
    .from('devices')
    .update({
      hardware_id: hardwareId,
      device_token_hash: tokenHash,
      activation_status: 'ACTIVATED',
      app_version: appVersion,
      last_seen_at: new Date().toISOString(),
    })
    .eq('id', device.id)
    .select('*')
    .single();

  if (updateError) return c.json({ error: updateError.message }, 500);

  return c.json({
    activated: true,
    device_id: updated.id,
    device_code: updated.device_code,
    device_token: rawToken,
    license_status: updated.license_status,
    expiration_date: updated.expiration_date,
  });
});

// 3. POST /device/heartbeat
app.post('/device/heartbeat', async (c) => {
  const device = await authenticateDevice(c.req.header('Authorization'));
  if (!device) return c.json({ error: 'Unauthorized' }, 401);

  const body = await c.req.json().catch(() => ({}));
  const appVersion = body.app_version ? String(body.app_version) : device.app_version;

  let licenseStatus = device.license_status;
  if (
    licenseStatus === 'ACTIVE' &&
    device.expiration_date &&
    new Date(device.expiration_date).getTime() <= Date.now()
  ) {
    licenseStatus = 'EXPIRED';
  }

  await supabase
    .from('devices')
    .update({
      last_seen_at: new Date().toISOString(),
      app_version: appVersion,
      license_status: licenseStatus,
    })
    .eq('id', device.id);

  return c.json({
    ok: true,
    server_time: new Date().toISOString(),
    license_status: licenseStatus,
    expiration_date: device.expiration_date,
  });
});

// 4. GET /device/license
app.get('/device/license', async (c) => {
  const device = await authenticateDevice(c.req.header('Authorization'));
  if (!device) return c.json({ error: 'Unauthorized' }, 401);

  let licenseStatus = device.license_status;
  if (
    licenseStatus === 'ACTIVE' &&
    device.expiration_date &&
    new Date(device.expiration_date).getTime() <= Date.now()
  ) {
    licenseStatus = 'EXPIRED';
    await supabase
      .from('devices')
      .update({ license_status: 'EXPIRED' })
      .eq('id', device.id);
  }

  const { data: settings } = await supabase
    .from('app_settings')
    .select('offline_grace_hours')
    .limit(1)
    .single();

  const payload = {
    device_code: device.device_code,
    license_status: licenseStatus,
    expiration_date: device.expiration_date,
    server_time: new Date().toISOString(),
    offline_grace_hours: settings?.offline_grace_hours ?? 24,
  };

  return c.json({
    ...payload,
    signature: signLicensePayload(payload),
  });
});

// 5. GET /device/config
app.get('/device/config', async (c) => {
  const device = await authenticateDevice(c.req.header('Authorization'));
  if (!device) return c.json({ error: 'Unauthorized' }, 401);

  const { data: settings } = await supabase
    .from('app_settings')
    .select('platform_name, logo_url, background_url, primary_color, welcome_message, blocked_message, offline_grace_hours, banner_urls, banner_interval_seconds, payment_pix_key, payment_link, payment_qr_url')
    .eq('tenant_id', device.tenant_id)
    .limit(1)
    .single();

  return c.json({
    ...(settings || {}),
    device_payment_link: device.custom_payment_link || settings?.payment_link || null,
    device_pix_key: device.custom_pix_key || settings?.payment_pix_key || null,
  });
});

// 5b. GET /device/messages (Active broadcasts for ALL or this device, respecting ONCE vs CONTINUOUS)
app.get('/device/messages', async (c) => {
  const device = await authenticateDevice(c.req.header('Authorization'));
  if (!device) return c.json({ error: 'Unauthorized' }, 401);

  const nowIso = new Date().toISOString();
  const { data: messages } = await supabase
    .from('device_messages')
    .select('id, title, body, target_type, duration_seconds, display_mode, created_at, expires_at')
    .eq('tenant_id', device.tenant_id)
    .eq('is_active', true)
    .or(`target_type.eq.ALL,device_id.eq.${device.id}`)
    .order('created_at', { ascending: false })
    .limit(10);

  const { data: views } = await supabase
    .from('device_message_views')
    .select('message_id, last_viewed_at')
    .eq('device_id', device.id);

  const viewMap = new Map((views || []).map((v) => [v.message_id, v.last_viewed_at]));
  const nowMs = Date.now();

  const valid = (messages || []).filter((m) => {
    if (m.expires_at && m.expires_at <= nowIso) return false;
    const lastViewed = viewMap.get(m.id);
    if (m.display_mode === 'ONCE' && lastViewed) return false;
    if (m.display_mode === 'CONTINUOUS' && lastViewed) {
      // 60s cooldown between continuous displays
      if (nowMs - new Date(lastViewed).getTime() < 60_000) return false;
    }
    return true;
  });

  return c.json({ messages: valid });
});

// 5b-ack. POST /device/messages/ack (Persist per-device message view in Supabase)
app.post('/device/messages/ack', async (c) => {
  const device = await authenticateDevice(c.req.header('Authorization'));
  if (!device) return c.json({ error: 'Unauthorized' }, 401);

  const body = await c.req.json().catch(() => ({}));
  const messageId = String(body.message_id || '').trim();
  if (!messageId) return c.json({ error: 'message_id is required' }, 400);

  const { data: msg } = await supabase
    .from('device_messages')
    .select('id, tenant_id, target_type, device_id, is_active')
    .eq('id', messageId)
    .single();

  if (
    !msg ||
    msg.tenant_id !== device.tenant_id ||
    !msg.is_active ||
    (msg.target_type === 'DEVICE' && msg.device_id !== device.id)
  ) {
    return c.json({ error: 'Forbidden: invalid or unauthorized message_id' }, 403);
  }

  const { data: existing } = await supabase
    .from('device_message_views')
    .select('id, view_count')
    .eq('message_id', messageId)
    .eq('device_id', device.id)
    .single();

  if (existing) {
    await supabase
      .from('device_message_views')
      .update({ last_viewed_at: new Date().toISOString(), view_count: existing.view_count + 1 })
      .eq('id', existing.id);
  } else {
    await supabase.from('device_message_views').insert({
      message_id: messageId,
      device_id: device.id,
      first_viewed_at: new Date().toISOString(),
      last_viewed_at: new Date().toISOString(),
      view_count: 1,
    });
  }

  return c.json({ ok: true });
});

// 5c. GET /device/apps (Allowed, blocked and favorite app policies)
app.get('/device/apps', async (c) => {
  const device = await authenticateDevice(c.req.header('Authorization'));
  if (!device) return c.json({ error: 'Unauthorized' }, 401);

  const { data: policies } = await supabase
    .from('device_app_policies')
    .select('package_name, app_label, is_favorite, is_allowed, sort_order')
    .eq('device_id', device.id)
    .order('sort_order', { ascending: true });

  return c.json({ policies: policies || [] });
});

// 5d. POST /device/apps/sync (Registers installed apps from TV Box without overwriting admin choices)
app.post('/device/apps/sync', async (c) => {
  const device = await authenticateDevice(c.req.header('Authorization'));
  if (!device) return c.json({ error: 'Unauthorized' }, 401);

  const body = await c.req.json().catch(() => ({}));
  const apps = Array.isArray(body.apps) ? body.apps : [];
  if (apps.length === 0) return c.json({ ok: true });

  const rows = apps
    .filter((a: { package_name?: string }) => typeof a.package_name === 'string' && a.package_name.trim())
    .map((a: { package_name: string; app_label?: string }) => ({
      device_id: device.id,
      package_name: a.package_name.trim(),
      app_label: (a.app_label || a.package_name).trim(),
    }));

  if (rows.length > 0) {
    await supabase
      .from('device_app_policies')
      .upsert(rows, { onConflict: 'device_id,package_name', ignoreDuplicates: true });
  }

  return c.json({ ok: true, synced: rows.length });
});

// 5e. GET /device/store-apps (Internal APK Store)
app.get('/device/store-apps', async (c) => {
  const device = await authenticateDevice(c.req.header('Authorization'));
  if (!device) return c.json({ error: 'Unauthorized' }, 401);

  const { data: apps } = await supabase
    .from('store_apps')
    .select('id, name, apk_url, description')
    .eq('tenant_id', device.tenant_id)
    .eq('is_active', true)
    .order('created_at', { ascending: false });

  return c.json({ apps: apps || [] });
});

// 6. GET /device/commands
app.get('/device/commands', async (c) => {
  const device = await authenticateDevice(c.req.header('Authorization'));
  if (!device) return c.json({ error: 'Unauthorized' }, 401);

  const { data: commands } = await supabase
    .from('device_commands')
    .select('*')
    .eq('device_id', device.id)
    .eq('status', 'PENDING')
    .order('created_at', { ascending: true });

  return c.json({ commands: commands || [] });
});

// 7. POST /device/commands/ack
app.post('/device/commands/ack', async (c) => {
  const device = await authenticateDevice(c.req.header('Authorization'));
  if (!device) return c.json({ error: 'Unauthorized' }, 401);

  const body = await c.req.json().catch(() => ({}));
  const commandId = String(body.command_id || '').trim();
  const status = body.status === 'FAILED' ? 'FAILED' : 'EXECUTED';

  if (!commandId) return c.json({ error: 'command_id is required' }, 400);

  const { error } = await supabase
    .from('device_commands')
    .update({ status, executed_at: new Date().toISOString() })
    .eq('id', commandId)
    .eq('device_id', device.id);

  if (error) return c.json({ error: error.message }, 500);
  return c.json({ ok: true });
});

// 8. GET /device/update (Precedence: device > tenant > global)
app.get('/device/update', async (c) => {
  const device = await authenticateDevice(c.req.header('Authorization'));
  if (!device) return c.json({ error: 'Unauthorized' }, 401);

  const currentCode = Number(c.req.query('version_code') || 0);
  const { data: versions } = await supabase
    .from('app_versions')
    .select('*')
    .eq('is_active', true)
    .gt('version_code', currentCode)
    .order('version_code', { ascending: false });

  const list = versions || [];
  const latest =
    list.find((v) => v.target_device_id === device.id) ||
    list.find((v) => v.target_tenant_id === device.tenant_id && !v.target_device_id) ||
    list.find((v) => !v.target_tenant_id && !v.target_device_id);

  if (!latest) {
    return c.json({ update_available: false });
  }

  return c.json({
    update_available: true,
    version_code: latest.version_code,
    version_name: latest.version_name,
    apk_url: latest.apk_url,
    release_notes: latest.release_notes,
    is_mandatory: latest.is_mandatory,
  });
});

// 9. ADMIN: Mercado Pago Secret Management (never returns token to frontend)
app.get('/admin/payments/mercadopago', async (c) => {
  const admin = await authenticateAdmin(c.req.header('Authorization'));
  if (!admin) return c.json({ error: 'Unauthorized' }, 401);

  const { data: settings } = await supabase
    .from('app_settings')
    .select('payment_mp_enabled')
    .eq('tenant_id', admin.profile.tenant_id)
    .limit(1)
    .single();

  return c.json({
    configured: isMpTokenConfigured(),
    enabled: Boolean(settings?.payment_mp_enabled),
  });
});

app.post('/admin/payments/mercadopago', async (c) => {
  const admin = await authenticateAdmin(c.req.header('Authorization'));
  if (!admin) return c.json({ error: 'Unauthorized' }, 401);

  const body = await c.req.json().catch(() => ({}));
  const accessToken = typeof body.access_token === 'string' ? body.access_token.trim() : '';

  if (accessToken) {
    saveEncryptedMpToken(accessToken);
  }

  if (typeof body.enabled === 'boolean') {
    const { data: settings } = await supabase
      .from('app_settings')
      .select('id')
      .eq('tenant_id', admin.profile.tenant_id)
      .limit(1)
      .single();
    if (settings) {
      await supabase
        .from('app_settings')
        .update({ payment_mp_enabled: body.enabled })
        .eq('id', settings.id);
    }
  }

  const { data: updated } = await supabase
    .from('app_settings')
    .select('payment_mp_enabled')
    .eq('tenant_id', admin.profile.tenant_id)
    .limit(1)
    .single();

  return c.json({
    configured: isMpTokenConfigured(),
    enabled: Boolean(updated?.payment_mp_enabled),
  });
});

app.delete('/admin/payments/mercadopago', async (c) => {
  const admin = await authenticateAdmin(c.req.header('Authorization'));
  if (!admin) return c.json({ error: 'Unauthorized' }, 401);

  if (fs.existsSync(MP_SECRET_FILE)) {
    fs.unlinkSync(MP_SECRET_FILE);
  }

  const { data: settings } = await supabase
    .from('app_settings')
    .select('id')
    .eq('tenant_id', admin.profile.tenant_id)
    .limit(1)
    .single();
  if (settings) {
    await supabase
      .from('app_settings')
      .update({ payment_mp_enabled: false })
      .eq('id', settings.id);
  }

  return c.json({ configured: false, enabled: false });
});

// 10. PUBLIC: Tenant Signup (8-hour trial, max 2 devices, transactional rollback)
app.post('/auth/register-tenant', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const name = String(body.name || '').trim();
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');

  if (!name || !email || password.length < 6) {
    return c.json({ error: 'Nome, e-mail e senha (mín. 6 caracteres) são obrigatórios.' }, 400);
  }

  const { data: authData, error: authError } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });

  if (authError || !authData.user) {
    return c.json({ error: authError?.message || 'Erro ao criar usuário.' }, 400);
  }

  const userId = authData.user.id;
  const trialEndsAt = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString();

  const { data: tenant, error: tenantError } = await supabase
    .from('tenants')
    .insert({
      name,
      owner_id: userId,
      is_master: false,
      plan_type: 'TRIAL',
      trial_ends_at: trialEndsAt,
      max_devices: 2,
      is_active: true,
    })
    .select('*')
    .single();

  if (tenantError || !tenant) {
    await supabase.auth.admin.deleteUser(userId);
    return c.json({ error: 'Erro ao criar empresa.' }, 500);
  }

  const { error: profileError } = await supabase.from('admin_profiles').insert({
    id: userId,
    email,
    full_name: name,
    role: 'tenant_admin',
    tenant_id: tenant.id,
    is_active: true,
  });

  if (profileError) {
    await supabase.from('tenants').delete().eq('id', tenant.id);
    await supabase.auth.admin.deleteUser(userId);
    return c.json({ error: 'Erro ao criar perfil administrativo.' }, 500);
  }

  await supabase.from('app_settings').insert({
    tenant_id: tenant.id,
    platform_name: name,
    primary_color: '#E50914',
    welcome_message: `Bem-vindo ao ${name}. Aproveite sua programação.`,
    blocked_message: 'ACESSO TEMPORARIAMENTE BLOQUEADO. Entre em contato com o administrador.',
  });

  return c.json({
    ok: true,
    tenant_id: tenant.id,
    trial_ends_at: trialEndsAt,
    max_devices: 2,
  }, 201);
});

// 11. ADMIN: Current Tenant Status & Server Time
app.get('/admin/tenant-status', async (c) => {
  const admin = await authenticateAdmin(c.req.header('Authorization'));
  if (!admin) return c.json({ error: 'Unauthorized' }, 401);

  const { data: tenant } = await supabase
    .from('tenants')
    .select('id, name, is_master, plan_type, trial_ends_at, max_devices, is_active')
    .eq('id', admin.profile.tenant_id)
    .single();

  return c.json({
    role: admin.profile.role,
    tenant,
    server_time: new Date().toISOString(),
  });
});

// 12. MASTER ONLY: Multi-Tenant Management
app.get('/master/tenants', async (c) => {
  const admin = await authenticateAdmin(c.req.header('Authorization'));
  if (!admin || admin.profile.role !== 'super_admin') return c.json({ error: 'Forbidden' }, 403);

  const [{ data: tenants }, { data: devices }] = await Promise.all([
    supabase.from('tenants').select('*').order('created_at', { ascending: false }),
    supabase.from('devices').select('id, tenant_id'),
  ]);

  const counts = new Map<string, number>();
  (devices || []).forEach((d) => counts.set(d.tenant_id, (counts.get(d.tenant_id) || 0) + 1));

  return c.json({
    tenants: (tenants || []).map((t) => ({ ...t, device_count: counts.get(t.id) || 0 })),
    server_time: new Date().toISOString(),
  });
});

app.post('/master/tenants/:id/lifetime', async (c) => {
  const admin = await authenticateAdmin(c.req.header('Authorization'));
  if (!admin || admin.profile.role !== 'super_admin') return c.json({ error: 'Forbidden' }, 403);

  const id = c.req.param('id');
  const { data, error } = await supabase
    .from('tenants')
    .update({ plan_type: 'LIFETIME', is_active: true })
    .eq('id', id)
    .select('*')
    .single();

  if (error) return c.json({ error: error.message }, 500);
  return c.json({ tenant: data });
});

app.post('/master/tenants/:id/block', async (c) => {
  const admin = await authenticateAdmin(c.req.header('Authorization'));
  if (!admin || admin.profile.role !== 'super_admin') return c.json({ error: 'Forbidden' }, 403);

  const id = c.req.param('id');
  const { data, error } = await supabase
    .from('tenants')
    .update({ plan_type: 'BLOCKED', is_active: false })
    .eq('id', id)
    .eq('is_master', false)
    .select('*')
    .single();

  if (error) return c.json({ error: error.message }, 500);
  return c.json({ tenant: data });
});

app.post('/master/tenants/:id/unblock', async (c) => {
  const admin = await authenticateAdmin(c.req.header('Authorization'));
  if (!admin || admin.profile.role !== 'super_admin') return c.json({ error: 'Forbidden' }, 403);

  const id = c.req.param('id');
  const { data: current } = await supabase.from('tenants').select('trial_ends_at').eq('id', id).single();
  const nextPlan =
    current?.trial_ends_at && new Date(current.trial_ends_at).getTime() > Date.now()
      ? 'TRIAL'
      : 'LIFETIME';

  const { data, error } = await supabase
    .from('tenants')
    .update({ plan_type: nextPlan, is_active: true })
    .eq('id', id)
    .select('*')
    .single();

  if (error) return c.json({ error: error.message }, 500);
  return c.json({ tenant: data });
});

app.patch('/master/tenants/:id/limit', async (c) => {
  const admin = await authenticateAdmin(c.req.header('Authorization'));
  if (!admin || admin.profile.role !== 'super_admin') return c.json({ error: 'Forbidden' }, 403);

  const id = c.req.param('id');
  const body = await c.req.json().catch(() => ({}));
  const maxDevices = Number(body.max_devices);
  if (!Number.isInteger(maxDevices) || maxDevices < 1) {
    return c.json({ error: 'max_devices inválido' }, 400);
  }

  const { data, error } = await supabase
    .from('tenants')
    .update({ max_devices: maxDevices })
    .eq('id', id)
    .select('*')
    .single();

  if (error) return c.json({ error: error.message }, 500);
  return c.json({ tenant: data });
});

app.get('/master/devices', async (c) => {
  const admin = await authenticateAdmin(c.req.header('Authorization'));
  if (!admin || admin.profile.role !== 'super_admin') return c.json({ error: 'Forbidden' }, 403);

  const { data: devices } = await supabase
    .from('devices')
    .select('id, device_code, device_name, customer_name, license_status, expiration_date, last_seen_at, tenant_id, tenants(name)')
    .order('created_at', { ascending: false });

  return c.json({ devices: devices || [] });
});

serve({ fetch: app.fetch, port: PORT }, () => {
  console.log(`LAUCH BOX FLIX Backend running on http://localhost:${PORT}`);
});
