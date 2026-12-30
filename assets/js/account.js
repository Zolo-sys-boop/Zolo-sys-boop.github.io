import { CONFIG, isSupabaseConfigured } from "./config.js";
import { getSupabase } from "./supabase.js";

const $ = (selector) => document.querySelector(selector);
const supabase = getSupabase();
const signedOutPanel = $("#signed-out-panel");
const dashboard = $("#account-dashboard");
const authMessage = $("#auth-message");
const loginButton = $("#telegram-login");
const COINS = ["BTC", "LTC", "XMR"];
let currentUser = null;
let activeAddresses = [];
let coinBalances = { BTC: 0, LTC: 0, XMR: 0 };
let assetRates = { BTC: 0, LTC: 0, XMR: 0 };

const money = (cents) => new Intl.NumberFormat(undefined, { style: "currency", currency: "USD" }).format((Number(cents) || 0) / 100);
const cryptoAmount = (value) => Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: 12 });
const dateText = (value) => value ? new Date(value).toLocaleString() : "—";

function setText(selector, value) {
  const element = $(selector);
  if (element) element.textContent = value ?? "";
}

function setFeedback(selector, message, isError = false) {
  const element = $(selector);
  if (!element) return;
  element.textContent = message;
  element.classList.toggle("error-text", isError);
}

function displayName(user) {
  const meta = user.user_metadata || {};
  const fullName = [meta.given_name, meta.family_name].filter(Boolean).join(" ");
  return meta.name || fullName || meta.preferred_username || meta.username || "Telegram user";
}

function showSignedOut(message = "Sign in with Telegram to open your customer account.", isError = false) {
  dashboard.classList.add("hidden");
  signedOutPanel.classList.remove("hidden");
  setFeedback("#auth-message", message, isError);
}

function showSignedIn(user) {
  currentUser = user;
  const meta = user.user_metadata || {};
  const name = displayName(user);
  const username = meta.preferred_username || meta.username || "Telegram account";
  signedOutPanel.classList.add("hidden");
  dashboard.classList.remove("hidden");
  setText("#account-name", name);
  setText("#account-username", username.startsWith("@") ? username : `@${username}`);
  setText("#account-avatar", (name.trim()[0] || "K").toLocaleUpperCase());
  loadWallet();
}

async function beginTelegramLogin() {
  if (!supabase) {
    setFeedback("#auth-message", "Setup needed: configure Supabase in assets/js/config.js and enable the Telegram custom OIDC provider.", true);
    return;
  }
  loginButton.disabled = true;
  setFeedback("#auth-message", "Opening Telegram sign-in…");
  const redirectTo = new URL("account.html", window.location.href).toString();
  const { error } = await supabase.auth.signInWithOAuth({
    provider: CONFIG.TELEGRAM_PROVIDER,
    options: { redirectTo, scopes: "openid profile" }
  });
  if (error) {
    loginButton.disabled = false;
    setFeedback("#auth-message", `Telegram sign-in could not start: ${error.message}`, true);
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
  currentUser = null;
  showSignedOut("You have signed out.");
}

function showWalletError(error, context) {
  const message = error?.message || String(error || "Unknown error");
  const setupHint = /does not exist|schema cache|could not find the function|function .* not found/i.test(message)
    ? " Run the latest supabase/storefront_cart.sql in the Supabase SQL Editor, then refresh the API schema."
    : "";
  setText("#wallet-notice", `${context}: ${message}.${setupHint}`);
  $("#wallet-notice").classList.add("wallet-notice-error");
}

function renderCoinBalances(rows) {
  coinBalances = { BTC: 0, LTC: 0, XMR: 0 };
  (rows || []).forEach((row) => {
    if (COINS.includes(row.asset)) coinBalances[row.asset] = Number(row.balance_cents) || 0;
  });
  COINS.forEach((asset) => setText(`#coin-${asset.toLowerCase()}`, money(coinBalances[asset])));
  const total = COINS.reduce((sum, asset) => sum + coinBalances[asset], 0);
  setText("#coin-total", money(total));
  setText("#wallet-available", money(total));
  updateWithdrawAvailable();
}

function updateWithdrawAvailable() {
  const asset = $("#withdraw-asset").value;
  const cents = coinBalances[asset] || 0;
  setText("#withdraw-available", `${money(cents)} available in ${asset}`);
  const input = $("#withdraw-amount");
  if (input) input.max = (cents / 100).toFixed(2);
}

function updateDepositEstimate() {
  const asset = $("#deposit-asset").value;
  const amount = Number($("#deposit-amount").value);
  const rate = assetRates[asset] || 0;
  if (!rate || !Number.isFinite(amount) || amount <= 0) { setText("#deposit-estimate", ""); return; }
  setText("#deposit-estimate", `≈ ${money(Math.max(1, Math.round(amount * rate * 100)))} credited instantly`);
}

async function loadWallet() {
  if (!currentUser || !supabase) return;
  $("#wallet-notice").textContent = "Loading your wallet…";
  $("#wallet-notice").classList.remove("wallet-notice-error");

  const [summaryResult, pinResult, addressResult, depositResult, withdrawalResult, ledgerResult, balancesResult, rateResult, orderResult] = await Promise.all([
    supabase.rpc("wallet_my_summary"),
    supabase.rpc("wallet_has_pin"),
    supabase.from("wallet_deposit_addresses").select("asset, network_label, address, instructions, is_active").eq("is_active", true),
    supabase.from("wallet_deposit_requests").select("id, asset, amount_crypto, txid, status, verified_credit_cents, review_note, created_at").order("created_at", { ascending: false }).limit(20),
    supabase.from("wallet_withdrawal_requests").select("id, asset, amount_cents, destination_address, status, payout_amount_crypto, payout_txid, review_note, created_at").order("created_at", { ascending: false }).limit(20),
    supabase.from("wallet_ledger").select("id, entry_type, amount_cents, delta_cents, asset, description, created_at").order("created_at", { ascending: false }).limit(30),
    supabase.rpc("wallet_my_balances"),
    supabase.from("wallet_asset_rates").select("asset, usd_per_unit"),
    supabase.from("orders").select("id, asset, total_cents, status, created_at, order_items(name, qty, unit_price_cents)").order("created_at", { ascending: false }).limit(20)
  ]);

  if (summaryResult.error) {
    showWalletError(summaryResult.error, "Could not load wallet summary");
    return;
  }

  const summary = Array.isArray(summaryResult.data) ? summaryResult.data[0] : summaryResult.data;
  setText("#wallet-deposited", money(summary?.total_deposited_cents));
  setText("#wallet-spent", money(summary?.total_spent_cents));
  setText("#wallet-withdrawn", money(summary?.total_withdrawn_cents));
  setText("#wallet-pending", money(summary?.pending_withdrawal_cents));

  if (balancesResult.error) showWalletError(balancesResult.error, "Could not load coin balances");
  else renderCoinBalances(balancesResult.data);

  assetRates = { BTC: 0, LTC: 0, XMR: 0 };
  (rateResult.data || []).forEach((row) => { assetRates[row.asset] = Number(row.usd_per_unit) || 0; });
  updateDepositEstimate();

  if (pinResult.error) {
    showWalletError(pinResult.error, "Could not check transaction PIN status");
  } else {
    const hasPin = pinResult.data === true;
    $("#pin-create-form").classList.toggle("hidden", hasPin);
    $("#pin-existing-controls").classList.toggle("hidden", !hasPin);
    setText("#pin-status", hasPin ? "PIN ACTIVE" : "SETUP REQUIRED");
  }

  if (addressResult.error) showWalletError(addressResult.error, "Could not load deposit addresses");
  activeAddresses = addressResult.data || [];
  renderDepositAddress();
  renderDepositRequests(depositResult.data || [], depositResult.error);
  renderWithdrawalRequests(withdrawalResult.data || [], withdrawalResult.error);
  renderLedger(ledgerResult.data || [], ledgerResult.error);
  renderOrders(orderResult.data || [], orderResult.error);

  if (!depositResult.error && !withdrawalResult.error && !ledgerResult.error && !pinResult.error && !addressResult.error && !balancesResult.error) {
    setText("#wallet-notice", "Wallet loaded. Deposits credit instantly; the administrator can reverse an invalid transaction ID.");
  }
}

function renderDepositAddress() {
  const asset = $("#deposit-asset").value;
  const record = activeAddresses.find((item) => item.asset === asset);
  const address = $("#deposit-address");
  const copy = $("#copy-deposit-address");
  address.textContent = record?.address || "Deposit address not configured.";
  copy.disabled = !record?.address;
  setText("#deposit-instructions", record ? `${record.network_label}: ${record.instructions || "Send only the selected asset on the correct network."}` : "The administrator must configure a public receiving address for this asset.");
  updateDepositEstimate();
}

function statusTag(status) {
  return `<span class="wallet-status-tag wallet-status-${String(status || "pending").toLowerCase()}">${String(status || "pending").toUpperCase()}</span>`;
}

function renderDepositRequests(rows, error) {
  const host = $("#customer-deposit-list");
  if (error) { host.textContent = `Could not load deposit notices: ${error.message}`; return; }
  if (!rows.length) { host.textContent = "No deposit notices yet."; return; }
  host.innerHTML = rows.map((row) => `<article class="wallet-record"><div class="wallet-record-top"><strong>${row.asset} · ${cryptoAmount(row.amount_crypto)}</strong>${statusTag(row.status)}</div><small>${dateText(row.created_at)}</small><small>TXID: ${escapeHtml(row.txid)}</small>${row.verified_credit_cents ? `<b>Credited: ${money(row.verified_credit_cents)}</b>` : ""}${row.review_note ? `<small>${escapeHtml(row.review_note)}</small>` : ""}</article>`).join("");
}

function renderWithdrawalRequests(rows, error) {
  const host = $("#customer-withdrawal-list");
  if (error) { host.textContent = `Could not load withdrawal requests: ${error.message}`; return; }
  if (!rows.length) { host.textContent = "No withdrawal requests yet."; return; }
  host.innerHTML = rows.map((row) => `<article class="wallet-record"><div class="wallet-record-top"><strong>${row.asset} · ${money(row.amount_cents)}</strong>${statusTag(row.status)}</div><small>${dateText(row.created_at)}</small><small>To: ${escapeHtml(row.destination_address)}</small>${row.payout_txid ? `<small>TXID: ${escapeHtml(row.payout_txid)}</small>` : ""}${row.review_note ? `<small>${escapeHtml(row.review_note)}</small>` : ""}</article>`).join("");
}

function renderLedger(rows, error) {
  const host = $("#wallet-ledger-list");
  if (error) { host.innerHTML = `<tr><td colspan="4">Could not load ledger: ${escapeHtml(error.message)}</td></tr>`; return; }
  if (!rows.length) { host.innerHTML = '<tr><td colspan="4" class="wallet-muted">No balance activity yet.</td></tr>'; return; }
  host.innerHTML = rows.map((row) => {
    const delta = Number(row.delta_cents) || 0;
    const change = delta > 0 ? `+${money(delta)}` : delta < 0 ? `−${money(Math.abs(delta))}` : money(0);
    return `<tr><td>${dateText(row.created_at)}</td><td>${escapeHtml(row.description || row.entry_type.replaceAll("_", " "))}</td><td>${escapeHtml(row.asset || "USD")}</td><td class="${delta >= 0 ? "wallet-positive" : "wallet-negative"}">${change}</td></tr>`;
  }).join("");
}

function renderOrders(rows, error) {
  const host = $("#customer-order-list");
  if (!host) return;
  if (error) { host.textContent = `Could not load orders: ${error.message}`; return; }
  if (!rows.length) { host.textContent = "No orders yet."; return; }
  host.innerHTML = rows.map((row) => `<article class="wallet-record">
    <div class="wallet-record-top"><strong>${escapeHtml(String(row.id).slice(0, 8))} · ${money(row.total_cents)}</strong>${statusTag(row.status)}</div>
    <small>${dateText(row.created_at)} · paid in ${escapeHtml(row.asset)}</small>
    <small>${(row.order_items || []).map((item) => `${escapeHtml(item.name)} ×${item.qty}`).join(" · ")}</small>
  </article>`).join("");
}

function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
}

async function submitDeposit(event) {
  event.preventDefault();
  const button = $("#deposit-submit");
  button.disabled = true;
  setFeedback("#deposit-feedback", "Submitting deposit…");
  const { error } = await supabase.rpc("wallet_submit_deposit", {
    p_asset: $("#deposit-asset").value,
    p_amount_crypto: Number($("#deposit-amount").value),
    p_txid: $("#deposit-txid").value.trim(),
    p_expected_credit_cents: null,
    p_customer_note: $("#deposit-note").value.trim()
  });
  button.disabled = false;
  if (error) { setFeedback("#deposit-feedback", error.message, true); return; }
  $("#deposit-form").reset();
  setFeedback("#deposit-feedback", "Deposit credited to your balance.");
  renderDepositAddress();
  await loadWallet();
}

async function submitWithdrawal(event) {
  event.preventDefault();
  if (!$("#pin-status").textContent.includes("ACTIVE")) {
    setFeedback("#withdraw-feedback", "Set up your transaction PIN before requesting a withdrawal.", true);
    return;
  }
  const asset = $("#withdraw-asset").value;
  const usd = Number($("#withdraw-amount").value);
  if (!Number.isFinite(usd) || usd <= 0 || usd * 100 > Number.MAX_SAFE_INTEGER) {
    setFeedback("#withdraw-feedback", "Enter a valid USD amount.", true);
    return;
  }
  const cents = Math.round(usd * 100);
  if (cents > (coinBalances[asset] || 0)) {
    setFeedback("#withdraw-feedback", `Not enough ${asset} balance.`, true);
    return;
  }
  const button = $("#withdraw-submit");
  button.disabled = true;
  setFeedback("#withdraw-feedback", "Submitting withdrawal request…");
  const { data, error } = await supabase.rpc("wallet_request_withdrawal", {
    p_asset: asset,
    p_amount_cents: cents,
    p_destination_address: $("#withdraw-address").value.trim(),
    p_pin: $("#withdraw-pin").value,
    p_customer_note: $("#withdraw-note").value.trim()
  });
  button.disabled = false;
  if (error) { setFeedback("#withdraw-feedback", error.message, true); return; }
  if (!data) { setFeedback("#withdraw-feedback", "PIN incorrect or temporarily locked. Check it and try again later.", true); return; }
  $("#withdraw-form").reset();
  setFeedback("#withdraw-feedback", `Withdrawal request submitted (${data}). The requested amount is reserved while it is reviewed.`);
  await loadWallet();
}

function showRecoveryCode(code) {
  if (!code) return;
  setText("#recovery-value", code);
  $("#recovery-display").classList.remove("hidden");
  $("#recovery-display").scrollIntoView({ behavior: "smooth", block: "center" });
}

async function createPin(event) {
  event.preventDefault();
  const pin = $("#pin-new").value;
  if (pin !== $("#pin-confirm").value) { setFeedback("#pin-feedback", "The PIN entries do not match.", true); return; }
  const { data, error } = await supabase.rpc("wallet_set_pin", { p_new_pin: pin });
  if (error) { setFeedback("#pin-feedback", error.message, true); return; }
  $("#pin-create-form").reset();
  showRecoveryCode(data);
  setFeedback("#pin-feedback", "Transaction PIN created. Save the recovery code displayed above.");
  await loadWallet();
}

async function changePin(event) {
  event.preventDefault();
  const newPin = $("#pin-change-new").value;
  const { data, error } = await supabase.rpc("wallet_change_pin", {
    p_current_pin: $("#pin-current").value,
    p_new_pin: newPin
  });
  if (error) { setFeedback("#pin-feedback", error.message, true); return; }
  if (data !== true) { setFeedback("#pin-feedback", "Current PIN incorrect or temporarily locked.", true); return; }
  $("#pin-change-form").reset();
  setFeedback("#pin-feedback", "PIN changed successfully. Your existing recovery code remains valid.");
}

async function resetPin(event) {
  event.preventDefault();
  const { data, error } = await supabase.rpc("wallet_reset_pin_with_recovery", {
    p_recovery_code: $("#recovery-code").value.trim(),
    p_new_pin: $("#pin-reset-new").value
  });
  if (error) { setFeedback("#pin-feedback", error.message, true); return; }
  if (!data) { setFeedback("#pin-feedback", "Recovery code incorrect or temporarily locked.", true); return; }
  $("#pin-recovery-form").reset();
  showRecoveryCode(data);
  setFeedback("#pin-feedback", "PIN reset. Your previous recovery code has been replaced; save this new code.");
}

async function copyRecovery() {
  const value = $("#recovery-value").textContent;
  try {
    await navigator.clipboard.writeText(value);
    setFeedback("#pin-feedback", "Recovery code copied. Store it somewhere private.");
  } catch {
    setFeedback("#pin-feedback", "Clipboard access was blocked. Select and copy the recovery code manually.", true);
  }
}

async function copyDepositAddress() {
  const value = $("#deposit-address").textContent;
  if (!value || value.includes("not configured")) return;
  try {
    await navigator.clipboard.writeText(value);
    setFeedback("#deposit-feedback", "Deposit address copied. Check the network and asset before sending.");
  } catch {
    setFeedback("#deposit-feedback", "Clipboard access was blocked. Select and copy the address manually.", true);
  }
}

loginButton.addEventListener("click", beginTelegramLogin);
$("#sign-out").addEventListener("click", signOut);
$("#deposit-asset").addEventListener("change", renderDepositAddress);
$("#deposit-amount").addEventListener("input", updateDepositEstimate);
$("#withdraw-asset").addEventListener("change", updateWithdrawAvailable);
$("#copy-deposit-address").addEventListener("click", copyDepositAddress);
$("#deposit-form").addEventListener("submit", submitDeposit);
$("#withdraw-form").addEventListener("submit", submitWithdrawal);
$("#pin-create-form").addEventListener("submit", createPin);
$("#pin-change-form").addEventListener("submit", changePin);
$("#pin-recovery-form").addEventListener("submit", resetPin);
$("#copy-recovery").addEventListener("click", copyRecovery);
$("#refresh-wallet").addEventListener("click", loadWallet);
$("#refresh-orders").addEventListener("click", loadWallet);

if (!isSupabaseConfigured()) {
  loginButton.disabled = true;
  showSignedOut("Setup needed: configure Supabase in assets/js/config.js and enable the Telegram custom OIDC provider.", true);
} else {
  supabase.auth.getSession().then(({ data, error }) => {
    if (error) { showSignedOut(`Could not load your session: ${error.message}`, true); return; }
    if (data.session?.user) showSignedIn(data.session.user);
    else showSignedOut();
  });
  supabase.auth.onAuthStateChange((event, session) => {
    if (session?.user) window.setTimeout(() => showSignedIn(session.user), 0);
    else if (event === "SIGNED_OUT") showSignedOut("You have signed out.");
  });
}
