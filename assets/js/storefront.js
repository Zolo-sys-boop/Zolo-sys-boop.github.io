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

function card(product) {
  const isOut = product.stock_status === "out";
  const badge = product.badge || "DIGITAL";
  const action = isOut
    ? ""
    : '<button class="add" type="button" data-inquire="' + escapeHtml(product.id) + '" aria-label="Enquire about ' + escapeHtml(product.name) + '">Enquire ↗</button>';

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

function setInquiryFeedback(message, isError = false) {
  const node = $("#inquiry-feedback");
  node.textContent = message;
  node.classList.toggle("error", isError);
}

function openInquiry(productId) {
  const product = state.products.find((item) => item.id === productId);
  const dialog = $("#inquiry-dialog");
  if (!product || !dialog) return;

  $("#inquiry-product-id").value = product.id;
  $("#inquiry-product-summary").textContent =
    product.name + " · " + (product.region || "Global") + " · " + money(product.price_usd);
  $("#inquiry-message").value = "";
  setInquiryFeedback("");
  dialog.showModal();
  $("#inquiry-message").focus();
}

function closeInquiry() {
  const dialog = $("#inquiry-dialog");
  if (dialog?.open) dialog.close();
}

function showInquiryToast(message) {
  const node = $("#inquiry-toast");
  node.textContent = message;
  node.classList.add("show");
  window.setTimeout(() => node.classList.remove("show"), 4200);
}

async function submitInquiry(event) {
  event.preventDefault();
  const supabase = getSupabase();
  const productId = $("#inquiry-product-id").value;
  const message = $("#inquiry-message").value.trim();
  const button = $("#inquiry-submit");

  if (!supabase || !isSupabaseConfigured()) {
    setInquiryFeedback("The enquiry service is not configured yet.", true);
    return;
  }
  if (message.length < 10 || message.length > 800) {
    setInquiryFeedback("Please enter a message between 10 and 800 characters.", true);
    return;
  }

  button.disabled = true;
  setInquiryFeedback("Sending your enquiry…");
  try {
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    if (sessionError || !sessionData.session?.user) {
      setInquiryFeedback("Your session has expired. Sign in again before sending an enquiry.", true);
      return;
    }

    const { data, error } = await supabase.rpc("submit_product_inquiry", {
      p_product_id: productId,
      p_message: message
    });

    if (error) {
      setInquiryFeedback(error.message, true);
      return;
    }

    closeInquiry();
    $("#inquiry-form").reset();
    showInquiryToast("Enquiry sent. You can track its status from your Account page.");
  } catch (error) {
    setInquiryFeedback(error?.message || "The enquiry could not be sent. Please try again.", true);
  } finally {
    button.disabled = false;
  }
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

document.addEventListener("click", (event) => {
  const button = event.target.closest("[data-inquire]");
  if (button) openInquiry(button.dataset.inquire);
});

$("#inquiry-close").addEventListener("click", closeInquiry);
$("#inquiry-cancel").addEventListener("click", closeInquiry);
$("#inquiry-dialog").addEventListener("click", (event) => {
  if (event.target === $("#inquiry-dialog")) closeInquiry();
});
$("#inquiry-form").addEventListener("submit", submitInquiry);

const year = $("#year");
if (year) year.textContent = new Date().getFullYear();

const client = getSupabase();
if (client) {
  client.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_IN" && session?.user) window.setTimeout(loadProducts, 0);
    if (event === "SIGNED_OUT") {
      state.products = [];
      renderProducts();
      closeInquiry();
    }
  });
}

loadProducts();