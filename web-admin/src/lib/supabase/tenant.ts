import type { SupabaseClient } from '@supabase/supabase-js';

export async function getMyTenantId(supabase: SupabaseClient): Promise<string | null> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data } = await supabase
    .from('admin_profiles')
    .select('tenant_id')
    .eq('id', user.id)
    .single();

  return data?.tenant_id ?? null;
}
