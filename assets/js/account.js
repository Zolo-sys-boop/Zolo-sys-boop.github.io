import { CONFIG, isSupabaseConfigured } from "./config.js";
import { getSupabase } from "./supabase.js";

const $ = (selector) => document.querySelector(selector);
const supabase = getSupabase();
const signedOutPanel = $("#signed-out-panel");
const dashboard = $("#account-dashboard");
const authMessage = $("#auth-message");
const loginButton = $("#telegram-login");

function setMessage(message, isError = false) {
  authMessage.textContent = message;
  authMessage.classList.toggle("error-text", isError);
}

function displayName(user) {
  const meta = user.user_metadata || {};
  const fullName = [meta.given_name, meta.family_name].filter(Boolean).join(" ");
  return meta.name || fullName || meta.preferred_username || meta.username || "Telegram user";
}

function showSignedIn(user) {
  const meta = user.user_metadata || {};
  const name = displayName(user);
  const username = meta.preferred_username || meta.username || "Username not shared";
  signedOutPanel.classList.add("hidden");
  dashboard.classList.remove("hidden");
  $("#account-name").textContent = name;
  $("#account-username").textContent = username.startsWith("@") ? username : `@${username}`;
  $("#account-avatar").textContent = (name.trim()[0] || "K").toLocaleUpperCase();
}

function showSignedOut(message = "Sign in with Telegram to open your customer account.", isError = false) {
  dashboard.classList.add("hidden");
  signedOutPanel.classList.remove("hidden");
  setMessage(message, isError);
}

async function beginTelegramLogin() {
  if (!supabase) {
    setMessage("Setup needed: add your Supabase project URL and public publishable/anon key in assets/js/config.js.", true);
    return;
  }

  loginButton.disabled = true;
  setMessage("Opening Telegram sign-in…");
  const redirectTo = new URL("account.html", window.location.href).toString();
  const { error } = await supabase.auth.signInWithOAuth({
    provider: CONFIG.TELEGRAM_PROVIDER,
    options: {
      redirectTo,
      scopes: "openid profile"
    }
  });

  if (error) {
    loginButton.disabled = false;
    setMessage(`Telegram sign-in could not start: ${error.message}`, true);
  }
}

async function signOut() {
  const button = $("#sign-out");
  button.disabled = true;
  const { error } = await supabase.auth.signOut();
  button.disabled = false;
  if (error) {
    window.alert(`Could not sign out: ${error.message}`);
    return;
  }
  showSignedOut("You have signed out.");
}

loginButton.addEventListener("click", beginTelegramLogin);
$("#sign-out").addEventListener("click", signOut);

if (!isSupabaseConfigured()) {
  loginButton.disabled = true;
  showSignedOut("Setup needed: configure Supabase in assets/js/config.js and enable the Telegram custom OIDC provider.", true);
} else {
  supabase.auth.getSession().then(({ data, error }) => {
    if (error) {
      showSignedOut(`Could not load your session: ${error.message}`, true);
      return;
    }
    if (data.session?.user) showSignedIn(data.session.user);
    else showSignedOut();
  });

  supabase.auth.onAuthStateChange((event, session) => {
    if (session?.user) showSignedIn(session.user);
    else if (event === "SIGNED_OUT") showSignedOut("You have signed out.");
  });
}
