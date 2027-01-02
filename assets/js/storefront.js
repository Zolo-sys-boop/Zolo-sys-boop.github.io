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
  host.innerHTML = '<span class="label">FILTER</span>' + ["all", ...brands()].map((brand) => {
    const active = state.filter === brand ? "active" : "";
    const label = brand === "all" ? "All items" : brand;
    return '<button class="filter-button ' + active + '" type="button" data-filter="' + escapeHtml(brand) + '">' + escapeHtml(label) + '</button>';
  }).join("");

  host.querySelectorAll("button[data-filter]").forEach((button) => {
    button.addEventListener("click", () => {
      state.filter = button.dataset.filter;
      renderFilters();
      renderProducts();
    });
  });
}

function stockLabel(status) {
  if (status === "out") return '<span class="stock out">Out of stock</span>';
  if (status === "low") return '<span class="stock low">Low stock</span>';
  return '<span class="stock">In stock</span>';
}

function supportUrl(product) {
  const username = String(CONFIG.SUPPORT_TELEGRAM || "").replace(/^@/, "").trim();
  const message = "Hello, I would like to ask about: " + product.name + " (" + (product.region || "Global") + ").";
  if (/^[A-Za-z0-9_]{5,32}$/.test(username) && !username.toLowerCase().includes("your_")) {
    return "https://t.me/" + username + "?text=" + encodeURIComponent(message);
  }
  return CONFIG.SUPPORT_URL || "https://t.me/KardMarketAdmin";
}

function card(product) {
  const isOut = product.stock_status === "out";
  const badge = product.badge || "DIGITAL";
  const action = isOut
    ? '<span class="stock out">Currently unavailable</span>'
    : '<a class="add" href="' + escapeHtml(supportUrl(product)) + '" target="_blank" rel="noopener noreferrer">Enquire ↗</a>';

  return '<article class="card">' +
    '<div class="card-top"><span class="card-brand">' + escapeHtml(product.brand) + '</span><span class="card-badge ' + (product.is_featured ? "hot" : "") + '">' + escapeHtml(badge) + '</span></div>' +
    '<h3 class="card-name">' + escapeHtml(product.name) + '</h3>' +
    '<span class="card-region">' + escapeHtml(product.region || "Global") + '</span>' +
    '<p class="card-desc">' + escapeHtml(product.description || "") + '</p>' +
    '<div class="card-data"><div><span>DENOMINATION</span><strong>' + money(product.denomination) + '</strong></div><div><span>LISTING PRICE</span><strong class="price">' + money(product.price_usd) + '</strong></div></div>' +
    '<div class="card-foot">' + stockLabel(product.stock_status) + action + '</div>' +
    '</article>';
}

function renderProducts() {
  const host = $("#product-grid");
  if (!host) return;

  const list = state.products
    .filter((item) => state.filter === "all" || item.brand === state.filter)
    .slice()
    .sort((a, b) => Number(b.is_featured) - Number(a.is_featured) || Number(a.sort_order || 0) - Number(b.sort_order || 0));

  const count = $("#selection-count");
  if (count) count.textContent = list.length + (list.length === 1 ? " item" : " items");
  host.innerHTML = list.length
    ? list.map(card).join("")
    : '<div class="state"><strong>No listings here yet.</strong>Check back later or contact support.</div>';

  const available = state.products.filter((item) => item.stock_status !== "out").length;
  const stockNode = $("#stat-stock");
  const listingNode = $("#stat-listings");
  const ticker = $("#ticker-stock");
  if (stockNode) stockNode.textContent = String(available);
  if (listingNode) listingNode.textContent = String(state.products.length);
  if (ticker) ticker.innerHTML = "<b>" + available + "</b> in stock";
}

async function loadProducts() {
  const host = $("#product-grid");
  const supabase = getSupabase();
  if (!host) return;

  if (!supabase || !isSupabaseConfigured()) {
    host.innerHTML = '<div class="state"><strong>Store setup incomplete.</strong>The owner must connect the Supabase project.</div>';
    return;
  }

  const sessionResult = await supabase.auth.getSession();
  if (sessionResult.error) {
    host.innerHTML = '<div class="state"><strong>Sign-in could not be checked.</strong>' + escapeHtml(sessionResult.error.message) + '</div>';
    return;
  }
  if (!sessionResult.data.session?.user) {
    host.innerHTML = '<div class="state"><strong>Sign in to browse.</strong>Use the Telegram sign-in panel.</div>';
    return;
  }

  const { data, error } = await supabase
    .from("products")
    .select("id,name,brand,description,denomination,price_usd,region,badge,stock_status,is_featured,sort_order")
    .eq("is_active", true)
    .order("is_featured", { ascending: false })
    .order("sort_order", { ascending: true });

  if (error) {
    host.innerHTML = '<div class="state"><strong>Catalog could not load.</strong>' + escapeHtml(error.message) + '</div>';
    return;
  }

  state.products = Array.isArray(data) ? data : [];
  if (!state.products.some((item) => item.brand === state.filter)) state.filter = "all";
  renderFilters();
  renderProducts();
}

const year = $("#year");
if (year) year.textContent = new Date().getFullYear();

const client = getSupabase();
if (client) {
  client.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_IN" && session?.user) window.setTimeout(loadProducts, 0);
    if (event === "SIGNED_OUT") {
      state.products = [];
      renderProducts();
    }
  });
}

loadProducts();