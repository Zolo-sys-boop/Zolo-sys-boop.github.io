import { getSupabase } from "./supabase.js";

const KEY = "km-cart";
const $ = (selector) => document.querySelector(selector);
const supabase = getSupabase();
const drawer = $("#cart");
const scrim = $("#cart-scrim");
const body = $("#cart-body");
const countNode = $("#cart-count");
const totalNode = $("#cart-total");
const payAsset = $("#pay-asset");
const payBalance = $("#pay-balance");
const payAvailable = $("#pay-available");
const checkoutButton = $("#checkout");
const message = $("#cart-msg");
const noteField = $("#cart-note");

let balances = { BTC: 0, LTC: 0, XMR: 0 };

const money = (cents) => new Intl.NumberFormat(undefined, { style: "currency", currency: "USD" }).format((Number(cents) || 0) / 100);
const escapeHtml = (value = "") => String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function read() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(raw) ? raw.filter((line) => line && line.id && line.qty > 0) : [];
  } catch { return []; }
}

function write(lines) {
  localStorage.setItem(KEY, JSON.stringify(lines));
  render();
}

function total(lines = read()) {
  return lines.reduce((sum, line) => sum + Number(line.price_cents || 0) * Number(line.qty || 0), 0);
}

function setMessage(text, kind = "") {
  message.textContent = text;
  message.className = `cart-msg ${kind}`.trim();
}

function render() {
  const lines = read();
  const count = lines.reduce((sum, line) => sum + line.qty, 0);
  countNode.textContent = String(count);
  countNode.dataset.empty = count === 0 ? "true" : "false";
  const sum = total(lines);
  totalNode.textContent = money(sum);

  if (!lines.length) {
    body.innerHTML = '<p class="cart-empty">Your cart is empty.</p>';
  } else {
    body.innerHTML = lines.map((line) => `<div class="cart-line" data-id="${escapeHtml(line.id)}">
      <div><div class="cart-line-name">${escapeHtml(line.name)}</div><div class="cart-line-meta">${escapeHtml(line.brand || "")} · ${escapeHtml(line.region || "Global")}</div></div>
      <div class="cart-line-right"><span class="cart-line-price">${money(Number(line.price_cents) * line.qty)}</span>
      <div class="qty"><button type="button" data-step="-1">−</button><span>${line.qty}</span><button type="button" data-step="1">+</button></div></div>
    </div>`).join("");
  }

  const available = balances[payAsset.value] || 0;
  payAvailable.textContent = money(available);
  payBalance.classList.toggle("over", sum > available);
  checkoutButton.disabled = !lines.length || sum <= 0 || sum > available;
  checkoutButton.textContent = !lines.length ? "Cart is empty" : sum > available ? `Need ${money(sum - available)} more` : `Pay ${money(sum)}`;
}

function open() {
  drawer.classList.add("open");
  scrim.classList.add("open");
  drawer.setAttribute("aria-hidden", "false");
  refreshBalances();
}

function close() {
  drawer.classList.remove("open");
  scrim.classList.remove("open");
  drawer.setAttribute("aria-hidden", "true");
}

function add(product) {
  const lines = read();
  const existing = lines.find((line) => line.id === product.id);
  if (existing) existing.qty = Math.min(99, existing.qty + 1);
  else lines.push({
    id: product.id,
    name: product.name,
    brand: product.brand,
    region: product.region,
    price_cents: Math.round(Number(product.price_usd) * 100),
    qty: 1
  });
  write(lines);
  setMessage(`${product.name} added.`, "ok");
  open();
}

async function refreshBalances() {
  if (!supabase) return;
  const { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData.session?.user) { balances = { BTC: 0, LTC: 0, XMR: 0 }; render(); return; }
  const { data, error } = await supabase.rpc("wallet_my_balances");
  if (!error) {
    balances = { BTC: 0, LTC: 0, XMR: 0 };
    (data || []).forEach((row) => { balances[row.asset] = Number(row.balance_cents) || 0; });
  }
  render();
}

async function checkout() {
  const lines = read();
  if (!lines.length || !supabase) return;
  const { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData.session?.user) { setMessage("Sign in with Telegram first.", "error"); return; }

  checkoutButton.disabled = true;
  setMessage("Sending order…");

  const { data, error } = await supabase.rpc("wallet_purchase", {
    p_asset: payAsset.value,
    p_items: lines.map((line) => ({ product_id: line.id, qty: line.qty })),
    p_note: noteField.value.trim()
  });

  if (error) {
    setMessage(error.message, "error");
    checkoutButton.disabled = false;
    refreshBalances();
    return;
  }

  write([]);
  noteField.value = "";
  setMessage(`Paid. Order ${String(data).slice(0, 8)} — open the channel and send it to claim.`, "ok");
  window.dispatchEvent(new CustomEvent("km:balance-refresh"));
  refreshBalances();
}

document.addEventListener("click", (event) => {
  const addButton = event.target.closest("[data-add-to-cart]");
  if (addButton) {
    add(JSON.parse(addButton.dataset.addToCart));
    addButton.classList.add("added");
    addButton.textContent = "Added";
    window.setTimeout(() => { addButton.classList.remove("added"); addButton.textContent = "Add"; }, 1200);
    return;
  }

  const stepButton = event.target.closest("[data-step]");
  if (stepButton) {
    const id = stepButton.closest(".cart-line").dataset.id;
    const lines = read();
    const line = lines.find((item) => item.id === id);
    if (!line) return;
    line.qty += Number(stepButton.dataset.step);
    write(lines.filter((item) => item.qty > 0));
    return;
  }

  if (event.target.closest("#cart-open")) open();
  if (event.target.closest("#cart-close") || event.target.closest("#cart-scrim")) close();
});

payAsset.addEventListener("change", render);
checkoutButton.addEventListener("click", checkout);
window.addEventListener("storage", render);
window.addEventListener("km:balance-refresh", refreshBalances);
document.addEventListener("keydown", (event) => { if (event.key === "Escape") close(); });

render();
refreshBalances();
window.setInterval(refreshBalances, 60000);
