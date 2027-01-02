import { CONFIG, isSupabaseConfigured } from "./config.js";
import { getSupabase } from "./supabase.js";

const state = {
  products: [],
  filter: "all",
  stockCounts: new Map(),
  selectedProduct: null,
  requestKeys: new Map(),
};
const $ = (selector) => document.querySelector(selector);
const escapeHtml = (value = "") => String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (usd) => new Intl.NumberFormat(undefined, { style: "currency", currency: "USD" }).format(Number(usd) || 0);
const supabase = getSupabase();

function brands() {
  return [...new Set(state.products.map((product) => product.brand).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

function renderFilters() {
  const host = $("#catalog-filters");
  if (!host) return;
  host.innerHTML = '<span class="label">FILTER</span>' + ["all", ...brands()].map((brand) => {
    const active = state.filter === brand ? "active" : "";
    const label = brand === "all" ? "All items" : brand;
    return '<button class="filter-button ' + active + '" type="button" data-filter="' + escapeHtml(brand) + '" aria-pressed="' + (state.filter === brand ? "true" : "false") + '">' + escapeHtml(label) + '</button>';
  }).join("");

  host.querySelectorAll("button[data-filter]").forEach((button) => {
    button.addEventListener("click", () => {
      state.filter = button.dataset.filter;
      renderFilters();
      renderProducts();
    });
  });
}

function stockLabel(status, count) {
  if (status === "out" || count <= 0) return '<span class="stock out">Out of stock</span>';
  if (status === "low" || count <= 3) return '<span class="stock low">' + count + ' available</span>';
  return '<span class="stock">' + count + ' available</span>';
}

function card(product) {
  const availableCount = state.stockCounts.get(product.id) ?? 0;
  const unavailable = product.stock_status === "out" || availableCount <= 0;
  const action = unavailable
    ? '<span class="stock out">Unavailable</span>'
    : '<button class="add buy-button" type="button" data-buy="' + escapeHtml(product.id) + '">Buy with balance ↗</button>';

  return '<article class="card">' +
    '<div class="card-top"><span class="card-brand">' + escapeHtml(product.brand) + '</span><span class="card-badge ' + (product.is_featured ? "hot" : "") + '">' + escapeHtml(product.badge || "DIGITAL") + '</span></div>' +
    '<h3 class="card-name">' + escapeHtml(product.name) + '</h3>' +
    '<span class="card-region">' + escapeHtml(product.region || "Global") + '</span>' +
    '<p class="card-desc">' + escapeHtml(product.description || "") + '</p>' +
    '<div class="card-data"><div><span>DENOMINATION</span><strong>' + money(product.denomination) + '</strong></div><div><span>PRICE</span><strong class="price">' + money(product.price_usd) + '</strong></div></div>' +
    '<div class="card-foot">' + stockLabel(product.stock_status, availableCount) + action + '</div>' +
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
    : '<div class="state"><strong>No listings here yet.</strong>Check back later.</div>';

  const available = [...state.stockCounts.values()].reduce((sum, value) => sum + value, 0);
  const stockNode = $("#stat-stock");
  const listingNode = $("#stat-listings");
  const ticker = $("#ticker-stock");
  if (stockNode) stockNode.textContent = String(available);
  if (listingNode) listingNode.textContent = String(state.products.length);
  if (ticker) ticker.innerHTML = "<b>" + available + "</b> codes available";
}

function setBuyFeedback(message, isError = false) {
  const node = $("#buy-feedback");
  node.textContent = message;
  node.classList.toggle("error", isError);
}

function openBuyDialog(productId) {
  const product = state.products.find((item) => item.id === productId);
  const available = state.stockCounts.get(productId) ?? 0;
  if (!product || available <= 0 || product.stock_status === "out") return;

  state.selectedProduct = product;
  $("#buy-product-summary").textContent = product.name + " · " + (product.region || "Global") + " · " + money(product.price_usd);
  const quantity = $("#buy-quantity");
  quantity.innerHTML = "";
  for (let value = 1; value <= Math.min(10, available); value++) {
    const option = document.createElement("option");
    option.value = String(value);
    option.textContent = String(value);
    quantity.append(option);
  }
  $("#buy-form").classList.remove("hidden");
  $("#buy-delivery").classList.add("hidden");
  $("#buy-submit").disabled = false;
  $("#buy-submit").textContent = "Confirm purchase";
  setBuyFeedback("");
  $("#buy-dialog").showModal();
}

function closeBuyDialog() {
  const dialog = $("#buy-dialog");
  if (dialog?.open) dialog.close();
  state.selectedProduct = null;
}

function renderDeliveredCodes(codes) {
  return codes.map((item) =>
    '<article class="delivered-code"><div><span>GIFT CARD ' + escapeHtml(item.item ?? "") + '</span><strong>' + escapeHtml(item.productName) + '</strong></div>' +
    '<code>' + escapeHtml(item.code) + '</code><button type="button" class="text-button copy-gift-code" data-code="' + escapeHtml(item.code) + '">Copy code</button></article>'
  ).join("");
}

async function purchaseSelectedProduct(event) {
  event.preventDefault();
  const product = state.selectedProduct;
  if (!product || !supabase) return;

  const quantity = Number($("#buy-quantity").value);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
    setBuyFeedback("Choose a valid quantity.", true);
    return;
  }

  const key = product.id;
  let requestKey = state.requestKeys.get(key);
  if (!requestKey) {
    requestKey = crypto.randomUUID();
    state.requestKeys.set(key, requestKey);
  }

  const button = $("#buy-submit");
  button.disabled = true;
  setBuyFeedback("Checking your balance and reserving stock…");

  let orderId;
  try {
    const result = await supabase.rpc("wallet_purchase_product", {
      p_product_id: product.id,
      p_quantity: quantity,
      p_request_key: requestKey,
    });
    if (result.error || !result.data) {
      button.disabled = false;
      setBuyFeedback(result.error?.message || "Purchase could not be completed.", true);
      return;
    }
    orderId = result.data;
  } catch (error) {
    button.disabled = false;
    setBuyFeedback(error?.message || "The purchase request could not reach the store. Please retry; the same request key is retained to prevent a duplicate charge.", true);
    return;
  }

  state.requestKeys.delete(key);
  $("#buy-form").classList.add("hidden");
  $("#buy-delivery").classList.remove("hidden");
  $("#buy-delivery-codes").innerHTML = '<p class="inquiry-feedback">Retrieving your gift-card code…</p>';
  $("#buy-order-reference").textContent = "Order " + orderId;

  try {
    const { data: delivery, error: deliveryError } = await supabase.functions.invoke("reveal-order-codes", {
      body: { orderId },
    });

    if (deliveryError || !Array.isArray(delivery?.codes) || !delivery.codes.length) {
      $("#buy-delivery-codes").innerHTML =
        '<p class="inquiry-feedback error">Your purchase is complete, but the code could not be displayed right now. Open Account → Your digital orders and try View codes again. Contact support with the order ID if the problem continues.</p>';
    } else {
      $("#buy-delivery-codes").innerHTML = renderDeliveredCodes(delivery.codes);
    }
  } catch {
    $("#buy-delivery-codes").innerHTML =
      '<p class="inquiry-feedback error">Your purchase is complete, but delivery details could not be loaded. Open Account → Your digital orders and try View codes again.</p>';
  }

  if (await loadStockCounts()) renderProducts();
}

async function loadStockCounts() {
  if (!supabase) return true;
  if (!state.products.length) {
    state.stockCounts.clear();
    return true;
  }

  const productIds = state.products.map((product) => product.id);
  try {
    const { data, error } = await supabase.rpc("get_public_product_stock_counts", {
      p_product_ids: productIds,
    });
    if (error) throw error;
    state.stockCounts = new Map((data || []).map((row) => [row.product_id, Number(row.available_count) || 0]));
    return true;
  } catch {
    state.stockCounts.clear();
    const host = $("#product-grid");
    if (host) host.innerHTML = '<div class="state"><strong>Inventory service is not ready.</strong>Run the wallet and inventory database migration before publishing this catalog.</div>';
    return false;
  }
}

async function loadProducts() {
  const host = $("#product-grid");
  if (!host) return;

  try {
    const host = $("#product-grid");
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
    if (!(await loadStockCounts())) return;
    renderFilters();
    renderProducts();
  } catch (error) {
    host.innerHTML = '<div class="state"><strong>The catalog could not be reached.</strong>' + escapeHtml(error?.message || "Check your connection and refresh.") + '</div>';
  }
}
document.addEventListener("click", async (event) => {
  const target = event.target instanceof Element ? event.target : event.target?.parentElement;
  const buyButton = target?.closest("[data-buy]");
  if (buyButton) {
    openBuyDialog(buyButton.dataset.buy);
    return;
  }

  const copyButton = target?.closest(".copy-gift-code");
  if (copyButton) {
    const code = copyButton.dataset.code || "";
    try {
      await navigator.clipboard.writeText(code);
      copyButton.textContent = "Copied";
    } catch {
      copyButton.textContent = "Select and copy";
    }
  }
});

$("#buy-close").addEventListener("click", closeBuyDialog);
$("#buy-dialog").addEventListener("click", (event) => {
  if (event.target === $("#buy-dialog")) closeBuyDialog();
});
$("#buy-form").addEventListener("submit", purchaseSelectedProduct);

const year = $("#year");
if (year) year.textContent = new Date().getFullYear();

if (supabase) {
  supabase.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_IN" && session?.user) window.setTimeout(loadProducts, 0);
    if (event === "SIGNED_OUT") {
      state.products = [];
      state.stockCounts.clear();
      renderProducts();
      closeBuyDialog();
    }
  });
}

loadProducts();
