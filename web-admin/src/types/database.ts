export type ActivationStatus = 'PENDING' | 'ACTIVATED' | 'REVOKED';
export type LicenseStatus = 'PENDING' | 'ACTIVE' | 'BLOCKED' | 'EXPIRED';
export type DeviceMode = 'NORMAL' | 'MANAGED';
export type CommandType = 'BLOCK' | 'UNBLOCK' | 'SYNC_CONFIG' | 'UPDATE_APP' | 'REBOOT' | 'REFRESH_LICENSE';
export type CommandStatus = 'PENDING' | 'DELIVERED' | 'EXECUTED' | 'FAILED';

export interface AdminProfile {
  id: string;
  email: string;
  full_name: string;
  role: 'super_admin' | 'admin';
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface Device {
  id: string;
  device_code: string;
  activation_code: string | null;
  device_name: string;
  customer_name: string | null;
  hardware_id: string | null;
  activation_status: ActivationStatus;
  license_status: LicenseStatus;
  expiration_date: string | null;
  last_seen_at: string | null;
  app_version: string | null;
  device_mode: DeviceMode;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface DeviceLicense {
  id: string;
  device_id: string;
  start_date: string;
  expiration_date: string;
  days_granted: number | null;
  status: 'ACTIVE' | 'EXPIRED' | 'REVOKED';
  granted_by: string | null;
  created_at: string;
}

export interface DeviceCommand {
  id: string;
  device_id: string;
  command_type: CommandType;
  command_payload: Record<string, unknown>;
  status: CommandStatus;
  created_at: string;
  executed_at: string | null;
}

export interface AppSettings {
  id: string;
  platform_name: string;
  logo_url: string | null;
  background_url: string | null;
  primary_color: string;
  welcome_message: string;
  blocked_message: string;
  offline_grace_hours: number;
  banner_urls?: string[];
  banner_interval_seconds?: number;
  payment_pix_key?: string | null;
  payment_link?: string | null;
  payment_qr_url?: string | null;
  payment_mp_enabled?: boolean;
  updated_at: string;
}

export interface AppVersion {
  id: string;
  version_code: number;
  version_name: string;
  apk_url: string;
  release_notes: string | null;
  is_mandatory: boolean;
  is_active: boolean;
  created_at: string;
}
