import { createClient, type SupabaseClient, type User } from "npm:@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";

function readDefaultKeyMap(name: string): string {
  const value = Deno.env.get(name);
  if (!value) return "";
  try {
    const parsed = JSON.parse(value) as Record<string, string>;
    return typeof parsed.default === "string" ? parsed.default : "";
  } catch {
    return "";
  }
}

const publishableKey =
  readDefaultKeyMap("SUPABASE_PUBLISHABLE_KEYS") ||
  Deno.env.get("SUPABASE_ANON_KEY") ||
  "";
const secretKey =
  readDefaultKeyMap("SUPABASE_SECRET_KEYS") ||
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ||
  "";

if (!supabaseUrl || !publishableKey || !secretKey) {
  throw new Error("Missing Supabase URL, publishable key or secret key in Edge Function environment");
}

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export function jsonResponse(body: unknown, status = 200, headers: HeadersInit = {}) {
  const responseHeaders = new Headers(corsHeaders);
  new Headers(headers).forEach((value, key) => responseHeaders.set(key, value));
  responseHeaders.set("Content-Type", "application/json");

  return new Response(JSON.stringify(body), {
    status,
    headers: responseHeaders,
  });
}

export function serviceClient(): SupabaseClient {
  return createClient(supabaseUrl, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function getCaller(req: Request): Promise<{ user: User; client: SupabaseClient }> {
  const authorization = req.headers.get("Authorization") ?? "";
  if (!authorization.toLowerCase().startsWith("bearer ")) {
    throw new Error("Authentication required");
  }

  const client = createClient(supabaseUrl, publishableKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data, error } = await client.auth.getUser();
  if (error || !data.user) throw new Error("Your session is invalid or expired");
  return { user: data.user, client };
}

export async function requireAdmin(client: SupabaseClient): Promise<void> {
  const { data, error } = await client.rpc("is_admin");
  if (error || data !== true) throw new Error("Administrator access required");
}
