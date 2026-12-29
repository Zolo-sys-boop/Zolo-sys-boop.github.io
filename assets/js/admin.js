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

const escapeHtml = (value = "") => String(value).replace(/[&<>"']/g, (char) => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[char]));
function setMessage(message, isError = false) { authMessage.textContent = message; authMessage.classList.toggle("error-text", isError); }
function setFeedback(message, isError = false) { feedback.textContent = message; feedback.classList.toggle("error-text", isError); }
function showDashboard(user) {
  currentUser = user;
  authPanel.classList.add("hidden");
  dashboard.classList.remove("hidden");
  const identity = user.user_metadata?.preferred_username || user.user_metadata?.username || user.user_metadata?.name || user.id;
  $("#signed-in-as").textContent = `Signed in as ${identity}`;
  loadProducts();
}
function showAuth(message = "Connect your Telegram account to open the product manager.") {
  dashboard.classList.add("hidden");
  authPanel.classList.remove("hidden");
  setMessage(message);
}
async function checkAdmin(user) {
  const { data, error } = await supabase.rpc("is_admin");
  if (error) {
    showAuth(`Signed in, but the admin permission check failed: ${error.message}. Run the supplied database setup SQL.`);
    return false;
  }
  if (data !== true) {
    await supabase.auth.signOut();
    showAuth("This Telegram account is not on the store admin list. Add its Supabase user ID to public.admin_users in the SQL Editor, then sign in again.");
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
    options: {
      redirectTo: `${window.location.origin}/admin.html`,
      scopes: "openid profile"
    }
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

if (!isSupabaseConfigured()) {
  $("#telegram-login").disabled = true;
  setMessage("Setup needed: add your Supabase project URL and public anon/publishable key in assets/js/config.js. Then configure the Telegram OIDC provider in Supabase.", true);
} else {
  supabase.auth.getSession().then(async ({ data, error }) => {
    if (error) { showAuth(error.message); return; }
    if (data.session?.user) await checkAdmin(data.session.user);
  });
  supabase.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_IN" && session?.user) {
      window.setTimeout(() => { checkAdmin(session.user); }, 0);
    }
    if (event === "SIGNED_OUT") showAuth("You have signed out.");
  });
}
