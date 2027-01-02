import { CONFIG, isSupabaseConfigured } from "./config.js";
import { getSupabase } from "./supabase.js";

const gate = document.querySelector("#auth-gate");
const loginButton = document.querySelector("#auth-gate-login");
const status = document.querySelector("#auth-gate-status");
const supabase = getSupabase();

function setStatus(message, isError = false) {
  status.textContent = message;
  status.classList.toggle("auth-gate-error", isError);
}

function setPageLocked(locked) {
  gate.hidden = !locked;
  document.body.classList.toggle("auth-required", locked);
  for (const node of document.body.children) {
    if (node === gate || node.tagName === "SCRIPT") continue;
    node.inert = locked;
    if (locked) node.setAttribute("aria-hidden", "true");
    else node.removeAttribute("aria-hidden");
  }
  if (locked && !loginButton.disabled) loginButton.focus({ preventScroll: true });
}

async function startLogin() {
  if (!supabase || !isSupabaseConfigured()) {
    setStatus("The store owner must finish the Supabase configuration before sign-in can work.", true);
    return;
  }

  loginButton.disabled = true;
  setStatus("Connecting to Telegram…");
  const redirectTo = `${window.location.origin}${window.location.pathname}`;
  try {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: CONFIG.TELEGRAM_PROVIDER,
      options: {
        redirectTo,
        scopes: "openid profile"
      }
    });

    if (error) throw error;
  } catch (error) {
    loginButton.disabled = false;
    setStatus(`Telegram sign-in could not start: ${error?.message || "Check your connection and try again."}`, true);
  }
}

loginButton.addEventListener("click", startLogin);

async function initializeGate() {
  setPageLocked(true);

  if (!supabase || !isSupabaseConfigured()) {
    loginButton.disabled = true;
    setStatus("Store setup is incomplete. The owner must add the Supabase project URL and public key in assets/js/config.js and enable the Telegram OIDC provider.", true);
    return;
  }

  supabase.auth.onAuthStateChange((event, session) => {
    if (session?.user) {
      loginButton.disabled = false;
      setStatus("Signed in. Opening the store…");
      setPageLocked(false);
    } else if (event === "SIGNED_OUT") {
      loginButton.disabled = false;
      setStatus("You have signed out. Sign in with Telegram to continue.");
      setPageLocked(true);
    }
  });

  loginButton.disabled = true;
  setStatus("Checking your account…");
  const { data, error } = await supabase.auth.getSession();

  if (error) {
    loginButton.disabled = false;
    setStatus(`We couldn't check your sign-in: ${error.message}`, true);
    return;
  }

  if (data.session?.user) {
    loginButton.disabled = false;
    setPageLocked(false);
    return;
  }

  loginButton.disabled = false;
  setStatus("Sign in or create your account with Telegram to continue.");
}

initializeGate();
