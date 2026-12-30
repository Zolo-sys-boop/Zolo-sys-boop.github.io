export const CONFIG = {
  SUPABASE_URL: "https://zuatzudrswlcbdgfneya.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_nTlaaC4KPSlfRCs9PC6GjA_qBgnve9y",
  TELEGRAM_PROVIDER: "custom:telegram",
  SUPPORT_TELEGRAM: "your_support_username",
  SUPPORT_URL: "https://t.me/+rMrV_gkHLwM2Y2Qx"
};

export function isSupabaseConfigured() {
  return CONFIG.SUPABASE_URL.startsWith("https://") &&
    !CONFIG.SUPABASE_URL.includes("YOUR_PROJECT_REF") &&
    CONFIG.SUPABASE_ANON_KEY.length > 20 &&
    !CONFIG.SUPABASE_ANON_KEY.includes("YOUR_SUPABASE");
}
