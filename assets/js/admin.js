import { CONFIG, isSupabaseConfigured } from "./config.js";
import { getSupabase } from "./supabase.js";

const $ = (selector) => document.querySelector(selector);
const supabase = getSupabase();
const authPanel = $("#auth-panel");
const dashboard = $("#admin-dashboard");
const authMessage = $("#auth-message");
const feedback = $("#form-feedback");
let currentUser = null;
let products = [];
let depositRequests = [];
let withdrawalRequests = [];
let depositAddresses = [];

const escapeHtml = (value = "") => String(value).replace(/[&<>"']/g, (char) => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[char]));
const usd = (cents) => new Intl.NumberFormat(undefined, { style: "currency", currency: "USD" }).format((Number(cents) || 0) / 100);
const dateText = (value) => value ? new Date(value).toLocaleString() : "—";
const numberText = (value) => Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: 12 });

function setMessage(message, isError = false) { authMessage.textContent = message; authMessage.classList.toggle("error-text", isError); }
function setFeedback(message, isError = false) { feedback.textContent = message; feedback.classList.toggle("error-text", isError); }
function setWalletFeedback(message, isError = false) {
  const node = $("#wallet-admin-feedback");
  node.textContent = message;
  node.classList.toggle("error-text", isError);
}
function showAuth(message = "Connect your Telegram account to open the product manager.") {
  dashboard.classList.add("hidden");
  authPanel.classList.remove("hidden");
  setMessage(message);
}
function showDashboard(user) {
  currentUser = user;
  authPanel.classList.add("hidden");
  dashboard.classList.remove("hidden");
  const identity = user.user_metadata?.preferred_username || user.user_metadata?.username || user.user_metadata?.name || user.id;
  $("#signed-in-as").textContent = `Signed in as ${identity}`;
  loadProducts();
  loadWalletAdmin();
}

async function checkAdmin(user) {
  const { data, error } = await supabase.rpc("is_admin");
  if (error) {
    showAuth(`Signed in, but the admin permission check failed: ${error.message}. Check your database setup.`);
    return false;
  }
  if (data !== true) {
    await supabase.auth.signOut();
    showAuth("This Telegram account is not on the store admin list. Add its Supabase user ID to public.admin_users, then sign in again.");
    return false;
  }
  showDashboard(user);
  return true;
}

async function beginLogin() {
  if (!supabase) {
    setMessage("Add your Supabase URL and publishable/anon key in assets/js/config.js first.", true);
    return;
  }
  const { error } = await supabase.auth.signInWithOAuth({
    provider: CONFIG.TELEGRAM_PROVIDER,
    options: { redirectTo: `${window.location.origin}/admin.html`, scopes: "openid profile" }
  });
  if (error) setMessage(`Telegram sign-in could not start: ${error.message}`, true);
}

function setForm(product = null) {
  $("#product-form").reset();
  $("#product-id").value = product?.id || "";
  $("#product-name").value = product?.name || "";
  $("#product-brand").value = product?.brand || "Roblox";
  $("#product-denomination").value = product?.denomination ?? "";
  $("#product-price").value = product?.price_usd ?? "";
  $("#product-region").value = product?.region || "United States";
  $("#product-description").value = product?.description || "";
  $("#product-image").value = product?.image_url || "";
  $("#product-badge").value = product?.badge || "DIGITAL";
  $("#product-stock").value = product?.stock_status || "available";
  $("#product-active").checked = product?.is_active ?? true;
  $("#product-featured").checked = product?.is_featured ?? false;
  $("#product-order").value = product?.sort_order ?? 0;
  $("#form-heading").textContent = product ? "Edit this card" : "Add a card";
  $("#save-label").textContent = product ? "Update product" : "Save product";
  $("#cancel-edit").classList.toggle("hidden", !product);
  setFeedback("");
}

function safeImageUrl(value) {
  if (!value) return "";
  try { const url = new URL(value); return url.protocol === "https:" ? url.href : ""; } catch { return ""; }
}

function renderInventory() {
  const host = $("#inventory-list");
  $("#product-total").textContent = products.length;
  if (!products.length) {
    host.innerHTML = '<p class="inventory-empty">No products yet. Use the form to add your first card.</p>';
    return;
  }
  host.innerHTML = products.map((product) => `<article class="inventory-item">
    <div class="inventory-item-main"><span class="inventory-initial">${escapeHtml((product.brand || "G").slice(0,1).toUpperCase())}</span><div><strong>${escapeHtml(product.name)}</strong><span>${escapeHtml(product.brand)} · ${escapeHtml(product.region || "Global")} · $${Number(product.price_usd).toFixed(2)}</span></div></div>
    <div class="inventory-item-status"><span class="status-pill ${product.is_active ? "status-live" : "status-hidden"}">${product.is_active ? "Visible" : "Hidden"}</span><button class="text-button edit-product" data-id="${escapeHtml(product.id)}" type="button">Edit</button><button class="text-button danger-button delete-product" data-id="${escapeHtml(product.id)}" type="button">Delete</button></div>
  </article>`).join("");
  host.querySelectorAll(".edit-product").forEach((button) => button.addEventListener("click", () => {
    const product = products.find((item) => item.id === button.dataset.id);
    if (product) { setForm(product); window.scrollTo({ top: $(".product-editor").getBoundingClientRect().top + window.scrollY - 30, behavior: "smooth" }); }
  }));
  host.querySelectorAll(".delete-product").forEach((button) => button.addEventListener("click", () => deleteProduct(button.dataset.id)));
}

async function loadProducts() {
  const { data, error } = await supabase.from("products").select("*").order("sort_order", { ascending: true }).order("created_at", { ascending: false });
  if (error) { toast(`Could not load products: ${error.message}`); return; }
  products = data || [];
  renderInventory();
}

async function saveProduct(event) {
  event.preventDefault();
  if (!currentUser) return;
  const denomination = Number($("#product-denomination").value);
  const price = Number($("#product-price").value);
  const image = $("#product-image").value.trim();
  if (!Number.isFinite(denomination) || denomination <= 0 || !Number.isFinite(price) || price < 0) {
    setFeedback("Enter a positive card value and a non-negative listing price.", true); return;
  }
  if (image && !safeImageUrl(image)) { setFeedback("Image URL must begin with https://", true); return; }
  const payload = {
    name: $("#product-name").value.trim(),
    brand: $("#product-brand").value.trim(),
    denomination,
    price_usd: price,
    region: $("#product-region").value.trim() || "Global",
    description: $("#product-description").value.trim(),
    image_url: image || null,
    badge: $("#product-badge").value.trim() || "DIGITAL",
    stock_status: $("#product-stock").value,
    is_active: $("#product-active").checked,
    is_featured: $("#product-featured").checked,
    sort_order: Number.parseInt($("#product-order").value, 10) || 0
  };
  const id = $("#product-id").value;
  const button = $("#product-form button[type='submit']");
  button.disabled = true;
  setFeedback("Saving product…");
  const result = id
    ? await supabase.from("products").update(payload).eq("id", id)
    : await supabase.from("products").insert(payload);
  button.disabled = false;
  if (result.error) { setFeedback(`Save failed: ${result.error.message}`, true); return; }
  setFeedback("Product saved.");
  setForm();
  await loadProducts();
}

async function deleteProduct(id) {
  const product = products.find((item) => item.id === id);
  if (!product || !window.confirm(`Delete “${product.name}”? This cannot be undone.`)) return;
  const { error } = await supabase.from("products").delete().eq("id", id);
  if (error) { toast(`Delete failed: ${error.message}`); return; }
  toast("Product deleted.");
  await loadProducts();
  if ($("#product-id").value === id) setForm();
}

function walletErrorText(error) {
  const msg = error?.message || "Unknown error";
  if (/does not exist|schema cache|could not find the function/i.test(msg)) return `${msg}. Run supabase/crypto_wallet.sql in Supabase SQL Editor, then refresh the schema cache.`;
  return msg;
}

async function loadWalletAdmin() {
  setWalletFeedback("Loading wallet administration…");
  const [addressResult, depositsResult, withdrawalsResult] = await Promise.all([
    supabase.from("wallet_deposit_addresses").select("asset, network_label, address, instructions, is_active, updated_at").order("asset"),
    supabase.from("wallet_deposit_requests").select("id, user_id, asset, amount_crypto, txid, expected_credit_cents, status, customer_note, created_at").order("created_at", { ascending: false }).limit(100),
    supabase.from("wallet_withdrawal_requests").select("id, user_id, asset, amount_cents, destination_address, status, payout_amount_crypto, payout_txid, customer_note, created_at").order("created_at", { ascending: false }).limit(100)
  ]);

  if (addressResult.error || depositsResult.error || withdrawalsResult.error) {
    const firstError = addressResult.error || depositsResult.error || withdrawalsResult.error;
    setWalletFeedback(`Wallet tables/functions are not ready: ${walletErrorText(firstError)}`, true);
  } else {
    setWalletFeedback("Wallet administration loaded. Verify each transaction independently before approving or marking it paid.");
  }

  depositAddresses = addressResult.data || [];
  depositRequests = depositsResult.data || [];
  withdrawalRequests = withdrawalsResult.data || [];
  loadAddressForm();
  renderAdminDeposits();
  renderAdminWithdrawals();
}

function loadAddressForm() {
  const asset = $("#address-asset").value;
  const item = depositAddresses.find((row) => row.asset === asset);
  $("#address-network").value = item?.network_label || ({ BTC: "Bitcoin mainnet", LTC: "Litecoin mainnet", XMR: "Monero mainnet" }[asset]);
  $("#address-value").value = item?.address || "";
  $("#address-instructions").value = item?.instructions || "";
  $("#address-active").checked = item?.is_active ?? true;
  $("#save-address").textContent = item ? "Update public address" : "Save public address";
}

async function saveWalletAddress(event) {
  event.preventDefault();
  if (!currentUser) return;
  const asset = $("#address-asset").value;
  const address = $("#address-value").value.trim();
  if (address.length < 20) { setWalletFeedback("Enter a public address at least 20 characters long.", true); return; }
  const payload = {
    asset,
    network_label: $("#address-network").value.trim(),
    address,
    instructions: $("#address-instructions").value.trim(),
    is_active: $("#address-active").checked,
    updated_by: currentUser.id,
    updated_at: new Date().toISOString()
  };
  const button = $("#save-address");
  button.disabled = true;
  const { error } = await supabase.from("wallet_deposit_addresses").upsert(payload, { onConflict: "asset" });
  button.disabled = false;
  if (error) { setWalletFeedback(`Could not save address: ${walletErrorText(error)}`, true); return; }
  setWalletFeedback(`${asset} public receiving address saved.`);
  await loadWalletAdmin();
}

function renderAdminDeposits() {
  const host = $("#admin-deposit-list");
  const pending = depositRequests.filter((row) => row.status === "pending");
  if (!pending.length) { host.innerHTML = '<p class="wallet-muted">No pending deposits.</p>'; return; }
  host.innerHTML = pending.map((row) => `<article class="wallet-record wallet-admin-record">
    <div class="wallet-record-top"><strong>${escapeHtml(row.asset)} · ${numberText(row.amount_crypto)}</strong><span class="wallet-status-tag wallet-status-pending">PENDING</span></div>
    <small>Customer UUID: ${escapeHtml(row.user_id)}</small><small>Submitted: ${dateText(row.created_at)}</small>
    <small class="wallet-break">TXID: ${escapeHtml(row.txid)}</small>
    ${row.customer_note ? `<small>Note: ${escapeHtml(row.customer_note)}</small>` : ""}
    <label>Verified credit (USD)<input class="deposit-credit-input" data-id="${escapeHtml(row.id)}" type="number" min="0.01" step="0.01" placeholder="Enter verified USD amount"></label>
    <div class="wallet-action-row"><button class="button button-dark approve-deposit" data-id="${escapeHtml(row.id)}" type="button">Approve & credit</button><button class="button button-outline reject-deposit" data-id="${escapeHtml(row.id)}" type="button">Reject</button></div>
  </article>`).join("");
  host.querySelectorAll(".approve-deposit").forEach((button) => button.addEventListener("click", () => reviewDeposit(button.dataset.id, true)));
  host.querySelectorAll(".reject-deposit").forEach((button) => button.addEventListener("click", () => reviewDeposit(button.dataset.id, false)));
}

async function reviewDeposit(id, approve) {
  const amountInput = document.querySelector(`.deposit-credit-input[data-id="${CSS.escape(id)}"]`);
  let creditCents = null;
  if (approve) {
    const amount = Number(amountInput?.value);
    if (!Number.isFinite(amount) || amount <= 0) { setWalletFeedback("Enter the verified USD amount after checking the transaction on-chain.", true); return; }
    if (!window.confirm(`Credit this customer ${usd(Math.round(amount * 100))}? Confirm that you independently verified the destination wallet, asset, transaction, amount and required confirmations.`)) return;
    creditCents = Math.round(amount * 100);
  } else if (!window.confirm("Reject this deposit notice? No customer balance will be credited.")) return;
  const note = window.prompt("Optional review note:", "") ?? "";
  const { error } = await supabase.rpc("wallet_admin_review_deposit", {
    p_deposit_id: id,
    p_approve: approve,
    p_credit_cents: creditCents,
    p_admin_note: note
  });
  if (error) { setWalletFeedback(`Deposit review failed: ${walletErrorText(error)}`, true); return; }
  setWalletFeedback(approve ? "Deposit approved and credited." : "Deposit rejected.");
  await loadWalletAdmin();
}

function renderAdminWithdrawals() {
  const host = $("#admin-withdrawal-list");
  const pending = withdrawalRequests.filter((row) => row.status === "pending");
  if (!pending.length) { host.innerHTML = '<p class="wallet-muted">No pending withdrawal requests.</p>'; return; }
  host.innerHTML = pending.map((row) => `<article class="wallet-record wallet-admin-record">
    <div class="wallet-record-top"><strong>${escapeHtml(row.asset)} · ${usd(row.amount_cents)}</strong><span class="wallet-status-tag wallet-status-pending">PENDING</span></div>
    <small>Customer UUID: ${escapeHtml(row.user_id)}</small><small>Submitted: ${dateText(row.created_at)}</small>
    <small class="wallet-break">Destination: ${escapeHtml(row.destination_address)}</small>
    ${row.customer_note ? `<small>Note: ${escapeHtml(row.customer_note)}</small>` : ""}
    <label>Actual crypto amount sent<input class="payout-amount-input" data-id="${escapeHtml(row.id)}" type="number" min="0.00000001" step="any" placeholder="0.001"></label>
    <label>Outgoing transaction ID<input class="payout-txid-input" data-id="${escapeHtml(row.id)}" type="text" minlength="32" maxlength="200" placeholder="Paste outgoing transaction hash"></label>
    <div class="wallet-action-row"><button class="button button-dark mark-withdrawal-paid" data-id="${escapeHtml(row.id)}" type="button">Mark paid</button><button class="button button-outline reject-withdrawal" data-id="${escapeHtml(row.id)}" type="button">Reject & release</button></div>
  </article>`).join("");
  host.querySelectorAll(".mark-withdrawal-paid").forEach((button) => button.addEventListener("click", () => processWithdrawal(button.dataset.id, "paid")));
  host.querySelectorAll(".reject-withdrawal").forEach((button) => button.addEventListener("click", () => processWithdrawal(button.dataset.id, "reject")));
}

async function processWithdrawal(id, action) {
  let payoutAmount = null;
  let payoutTxid = null;
  if (action === "paid") {
    const amountInput = document.querySelector(`.payout-amount-input[data-id="${CSS.escape(id)}"]`);
    const txidInput = document.querySelector(`.payout-txid-input[data-id="${CSS.escape(id)}"]`);
    payoutAmount = Number(amountInput?.value);
    payoutTxid = txidInput?.value.trim();
    if (!Number.isFinite(payoutAmount) || payoutAmount <= 0 || !payoutTxid || payoutTxid.length < 32) {
      setWalletFeedback("Enter the actual crypto amount sent and the outgoing transaction ID.", true); return;
    }
    if (!window.confirm("Confirm that you have sent the cryptocurrency to the customer's destination address and checked the outgoing transaction?")) return;
  } else if (!window.confirm("Reject this withdrawal? The reserved USD balance will be released back to the customer.")) return;
  const note = window.prompt("Optional review note:", "") ?? "";
  const { error } = await supabase.rpc("wallet_admin_process_withdrawal", {
    p_withdrawal_id: id,
    p_action: action,
    p_payout_amount_crypto: payoutAmount,
    p_payout_txid: payoutTxid,
    p_admin_note: note
  });
  if (error) { setWalletFeedback(`Withdrawal update failed: ${walletErrorText(error)}`, true); return; }
  setWalletFeedback(action === "paid" ? "Withdrawal marked paid and transaction recorded." : "Withdrawal rejected and reserved balance released.");
  await loadWalletAdmin();
}

function toast(message) {
  const node = $("#toast");
  node.textContent = message;
  node.classList.add("show");
  window.setTimeout(() => node.classList.remove("show"), 3400);
}

async function signOut() {
  const { error } = await supabase.auth.signOut();
  if (error) toast(error.message);
  currentUser = null;
  setForm();
  showAuth("You have signed out.");
}

$("#telegram-login").addEventListener("click", beginLogin);
$("#product-form").addEventListener("submit", saveProduct);
$("#cancel-edit").addEventListener("click", () => setForm());
$("#refresh-products").addEventListener("click", loadProducts);
$("#sign-out").addEventListener("click", signOut);
$("#wallet-address-form").addEventListener("submit", saveWalletAddress);
$("#address-asset").addEventListener("change", loadAddressForm);
$("#refresh-wallet-admin").addEventListener("click", loadWalletAdmin);

if (!isSupabaseConfigured()) {
  $("#telegram-login").disabled = true;
  setMessage("Add your Supabase URL and public anon/publishable key in assets/js/config.js first, then configure Telegram OIDC.", true);
} else {
  supabase.auth.getSession().then(async ({ data, error }) => {
    if (error) { showAuth(error.message); return; }
    if (data.session?.user) await checkAdmin(data.session.user);
  });
  supabase.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_IN" && session?.user) window.setTimeout(() => checkAdmin(session.user), 0);
    if (event === "SIGNED_OUT") showAuth("You have signed out.");
  });
}
