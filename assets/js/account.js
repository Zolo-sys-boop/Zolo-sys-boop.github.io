import { CONFIG, isSupabaseConfigured } from "./config.js";
import { getSupabase } from "./supabase.js";

const supabase = getSupabase();
const signedOutPanel = document.getElementById("signed-out-panel");
const dashboard = document.getElementById("account-dashboard");
const loginButton = document.getElementById("telegram-login");
const authMessage = document.getElementById("auth-message");
const signOutButton = document.getElementById("sign-out");

function setMessage(message, isError = false) {
  if (!authMessage) return;
  authMessage.textContent = message;
  authMessage.classList.toggle("error-text", isError);
}

function displayName(user) {
  const meta = user.user_metadata || {};
  const fullName = [meta.given_name, meta.family_name].filter(Boolean).join(" ");
  return meta.name || fullName || meta.preferred_username || meta.username || "Telegram user";
}

function showSignedOut(message, isError = false) {
  if (dashboard) dashboard.classList.add("hidden");
  if (signedOutPanel) signedOutPanel.classList.remove("hidden");
  setMessage(message, isError);
}

function showAccount(user) {
  if (signedOutPanel) signedOutPanel.classList.add("hidden");
  if (dashboard) dashboard.classList.remove("hidden");
  const meta = user.user_metadata || {};
  const name = document.getElementById("account-name");
  const username = document.getElementById("account-username");
  if (name) name.textContent = displayName(user);
  if (username) username.textContent = meta.preferred_username || meta.username ? "@" + (meta.preferred_username || meta.username) : "Signed in with Telegram";
}

async function beginLogin() {
  if (!supabase || !isSupabaseConfigured()) {
    setMessage("Store sign-in is not configured. The owner must check assets/js/config.js and the Telegram OIDC provider.", true);
    return;
  }

  loginButton.disabled = true;
  setMessage("Connecting to Telegram…");
  const redirectTo = window.location.origin + window.location.pathname;
  const { error } = await supabase.auth.signInWithOAuth({
    provider: CONFIG.TELEGRAM_PROVIDER,
    options: { redirectTo, scopes: "openid profile" }
  });
  if (error) {
    loginButton.disabled = false;
    setMessage("Telegram sign-in could not start: " + error.message, true);
  }
}

if (!supabase || !isSupabaseConfigured()) {
  if (loginButton) loginButton.disabled = true;
  showSignedOut("Store setup is incomplete. The owner must configure Supabase before sign-in can work.", true);
} else {
  if (loginButton) loginButton.addEventListener("click", beginLogin);

  supabase.auth.onAuthStateChange((event, session) => {
    if (session?.user) showAccount(session.user);
    else if (event === "SIGNED_OUT") showSignedOut("You have signed out. Sign in with Telegram to continue.");
  });

  const { data, error } = await supabase.auth.getSession();
  if (error) showSignedOut("We could not check your sign-in: " + error.message, true);
  else if (data.session?.user) showAccount(data.session.user);
  else showSignedOut("Sign in with Telegram to open your customer account.");
}

if (signOutButton && supabase) {
  signOutButton.addEventListener("click", async () => {
    signOutButton.disabled = true;
    const { error } = await supabase.auth.signOut();
    signOutButton.disabled = false;
    if (error) setMessage("Sign-out failed: " + error.message, true);
  });
}