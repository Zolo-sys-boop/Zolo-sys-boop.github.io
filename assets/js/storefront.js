import { CONFIG, isSupabaseConfigured } from "./config.js";
import { getSupabase } from "./supabase.js";

const state = { products: [], filter: "all" };
const $ = (selector) => document.querySelector(selector);
const escapeHtml = (value = "") => String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (usd) => new Intl.NumberFormat(undefined, { style: "currency", currency: "USD" }).format(Number(usd) || 0);

function brands() {
  return [...new Set(state.products.map((product) => product.brand).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

function renderFilters() {
  const host = $("#catalog-filters");
  if (!host) return;
  host.innerHTML = '<span class="label">FILTER</span>' + ['all', ...brands()].map((brand) => {
    const active = state.filter === brand ? "active" : "";
    return `<button class="filter-button ${active}" data-filter="${escapeHtml(brand)}">${escapeHtml(brand === "all" ? "All" : brand)}</button>`;
  }).join("");
  host.querySelectorAll("button").forEach((button) => {
    button.addEventListener("click", () => { state.filter = button.dataset.filter; renderFilters(); renderProducts(); });
  });
}

function stockLabel(status) {
  if (status === "out") return '<span class="stock out">Out of stock</span>';
  if (status === "low") return '<span class="stock low">Low stock</span>';
  return '<span class="stock">In stock</span>';
}

function card(product) {
  const isOut = product.stock_status === "out";
  const payload = escapeHtml(JSON.stringify({
    id: product.id,
    name: product.name,
    brand: product.brand,
    region: product.region,
    price_usd: product.price_usd
  }));
  const hot = product.is_featured ? "hot" : "";
  return `<article class="card">
    <div class="card-top"><span class="card-brand">${escapeHtml(product.brand)}</span><span class="card-badge ${hot}">${escapeHtml(product.badge || "DIGITAL")}</span></div>
    <h3 class="card-name">${escapeHtml(product.name)}</h3>
    <span class="card-region">${escapeHtml(product.region || "Global")}</span>
    <p class="card-desc">${escapeHtml(product.description || "")}</p>
    <div class="card-data">
      <div><span>VALUE</span><strong>${money(product.denomination)}</strong></div>
      <div><span>PRICE</span><strong class="price">${money(product.price_usd)}</strong></div>
    </div>
    <div class="card-foot">
      ${stockLabel(product.stock_status)}
      <button class="add" type="button" ${isOut ? "disabled" : ""} data-add-to-cart="${payload}">${isOut ? "Sold out" : "Add"}</button>
    </div>
  </article>`;
}

function renderProducts() {
  const host = $("#product-grid");
  if (!host) return;
  const list = state.products
    .filter((item) => state.filter === "all" || item.brand === state.filter)
    .sort((a, b) => Number(b.is_featured) - Number(a.is_featured) || Number(a.sort_order || 0) - Number(b.sort_order || 0));

  $("#selection-count").textContent = `${String(list.length).padStart(2, "0")} items`;
  host.innerHTML = list.length ? list.map(card).join("") : '<div class="state"><strong>Nothing listed here yet.</strong>Check back after the next drop.</div>';

  const live = state.products.filter((item) => item.stock_status !== "out").length;
  $("#stat-stock").textContent = String(live);
  $("#stat-listings").textContent = String(state.products.length);
  const ticker = $("#ticker-stock");
  if (ticker) ticker.innerHTML = `<b>${live}</b> in stock`;
}

async function loadProducts() {
  const host = $("#product-grid");
  const supabase = getSupabase();

  if (!supabase || !isSupabaseConfigured()) {
    host.innerHTML = '<div class="state"><strong>Store setup incomplete.</strong>Connect Supabase to load the catalog.</div>';
    return;
  }

  const { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData.session?.user) return;

  const { data, error } = await supabase
    .from("products")
    .select("*")
    .eq("is_active", true)
    .order("is_featured", { ascending: false })
    .order("sort_order", { ascending: true });

  if (error) {
    host.innerHTML = `<div class="state"><strong>Catalog could not load.</strong>${escapeHtml(error.message)}</div>`;
    return;
  }

  state.products = data || [];
  renderFilters();
  renderProducts();
}

$("#year").textContent = new Date().getFullYear();

const client = getSupabase();
if (client) {
  client.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_IN" && session?.user) window.setTimeout(loadProducts, 0);
  });
}

loadProducts();
