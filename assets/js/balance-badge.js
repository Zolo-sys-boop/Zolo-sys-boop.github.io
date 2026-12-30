import { getSupabase } from "./supabase.js";

const badge = document.getElementById("balance-badge");
const supabase = getSupabase();
const format = (cents) => new Intl.NumberFormat(undefined, { style: "currency", currency: "USD" }).format((Number(cents) || 0) / 100);

if (badge && supabase) {
  const show = (cents) => {
    if (cents === null) { badge.classList.add("hidden"); return; }
    const target = badge.querySelector("[data-balance-value]");
    if (target) target.textContent = format(cents);
    badge.classList.remove("hidden");
  };

  const refresh = async () => {
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData.session?.user) { show(null); return; }
    const { data, error } = await supabase.rpc("wallet_my_total_cents");
    show(error ? null : Number(data) || 0);
  };

  refresh();
  supabase.auth.onAuthStateChange(() => window.setTimeout(refresh, 0));
  window.setInterval(refresh, 60000);
}
