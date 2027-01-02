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
let inquiries = [];
let authCheckInProgress = false;

const escapeHtml = (value = "") => String(value).replace(/[&<>"']/g, (char) => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[char]));
const money = (value) => new Intl.NumberFormat(undefined, { style: "currency", currency: "USD" }).format(Number(value) || 0);
const moneyCents = (cents) => money((Number(cents) || 0) / 100);

function setMessage(message, isError = false) {
  authMessage.textContent = message;
  authMessage.classList.toggle("error-text", isError);
}

function setFeedback(message, isError = false) {
  feedback.textContent = message;
  feedback.classList.toggle("error-text", isError);
}

function showAuth(message, isError = false) {
  currentUser = null;
  dashboard.classList.add("hidden");
  authPanel.classList.remove("hidden");
  setMessage(message, isError);
}

function showDashboard(user) {
  currentUser = user;
  authPanel.classList.add("hidden");
  dashboard.classList.remove("hidden");
  const meta = user.user_metadata || {};
  const identity = meta.preferred_username || meta.username || meta.name || user.id;
  $("#signed-in-as").textContent = "Signed in as " + identity;
  loadProducts();
  loadInquiries();
  loadGiftStockCounts();
  loadWalletActivity();
}

async function checkAdmin(user) {
  if (!supabase || authCheckInProgress) return;
  authCheckInProgress = true;
  try {
    const { data, error } = await supabase.rpc("is_admin");
    if (error) {
      showAuth("The administrator check failed: " + error.message + ". Check the Supabase schema and policies.", true);
      return;
    }
    if (data !== true) {
      await supabase.auth.signOut();
      showAuth("This Telegram account is not approved for administration. Add its Supabase user UUID to public.admin_users, then sign in again.", true);
      return;
    }
    showDashboard(user);
  } catch (error) {
    showAuth("The administrator check could not finish: " + (error?.message || "Check your connection and refresh the page."), true);
  } finally {
    authCheckInProgress = false;
  }
}

async function beginLogin() {
  if (!supabase || !isSupabaseConfigured()) {
    setMessage("Add the Supabase project URL and public key in assets/js/config.js first.", true);
    return;
  }
  const button = $("#telegram-login");
  button.disabled = true;
  setMessage("Connecting to Telegram…");
  try {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: CONFIG.TELEGRAM_PROVIDER,
      options: { redirectTo: window.location.origin + "/admin.html", scopes: "openid profile" }
    });
    if (error) throw error;
  } catch (error) {
    button.disabled = false;
    setMessage("Telegram sign-in could not start: " + (error?.message || "Check your connection and try again."), true);
  }
}

function safeImageUrl(value) {
  if (!value) return "";
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.href : "";
  } catch {
    return "";
  }
}

function setForm(product = null) {
  $("#product-form").reset();
  $("#product-id").value = product?.id || "";
  $("#product-name").value = product?.name || "";
  $("#product-brand").value = product?.brand || "";
  $("#product-denomination").value = product?.denomination ?? "";
  $("#product-price").value = product?.price_usd ?? "";
  $("#product-region").value = product?.region || "Global";
  $("#product-description").value = product?.description || "";
  $("#product-image").value = product?.image_url || "";
  $("#product-badge").value = product?.badge || "DIGITAL";
  $("#product-stock").value = product?.stock_status || "available";
  $("#product-active").checked = product?.is_active ?? false;
  $("#product-featured").checked = product?.is_featured ?? false;
  $("#product-order").value = product?.sort_order ?? 0;
  $("#form-heading").textContent = product ? "Edit listing" : "Add a listing";
  $("#save-label").textContent = product ? "Update listing" : "Save listing";
  $("#cancel-edit").classList.toggle("hidden", !product);
  setFeedback("");
}

function renderInventory() {
  const host = $("#inventory-list");
  $("#product-total").textContent = String(products.length);
  if (!products.length) {
    host.innerHTML = '<p class="inventory-empty">No listings yet. Use the form to add your first product.</p>';
    return;
  }

  host.innerHTML = products.map((product) => {
    const status = product.is_active ? "Visible" : "Hidden";
    return '<article class="inventory-item">' +
      '<div class="inventory-item-main"><span class="inventory-initial">' + escapeHtml((product.brand || "G").slice(0, 1).toUpperCase()) + '</span>' +
      '<div><strong>' + escapeHtml(product.name) + '</strong><span>' + escapeHtml(product.brand) + ' · ' + escapeHtml(product.region || "Global") + ' · ' + money(product.price_usd) + '</span></div></div>' +
      '<div class="inventory-item-status"><span class="status-pill ' + (product.is_active ? "status-live" : "status-hidden") + '">' + status + '</span>' +
      '<button class="text-button edit-product" data-id="' + escapeHtml(product.id) + '" type="button">Edit</button>' +
      '<button class="text-button danger-button delete-product" data-id="' + escapeHtml(product.id) + '" type="button">Delete</button></div></article>';
  }).join("");

  host.querySelectorAll(".edit-product").forEach((button) => button.addEventListener("click", () => {
    const product = products.find((item) => item.id === button.dataset.id);
    if (product) {
      setForm(product);
      window.scrollTo({ top: $(".product-editor").getBoundingClientRect().top + window.scrollY - 30, behavior: "smooth" });
    }
  }));
  host.querySelectorAll(".delete-product").forEach((button) => button.addEventListener("click", () => deleteProduct(button.dataset.id)));
}

async function loadProducts() {
  if (!currentUser || !supabase) return;
  try {
    const { data, error } = await supabase
      .from("products")
      .select("*")
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: false });

    if (error) {
      toast("Could not load listings: " + error.message);
      return;
    }
    products = Array.isArray(data) ? data : [];
    renderInventory();
    populateGiftStockProductSelect();
  } catch (error) {
    toast("Could not load listings: " + (error?.message || "Check your connection and retry."));
  }
}

async function saveProduct(event) {
  event.preventDefault();
  if (!currentUser || !supabase) return;

  const name = $("#product-name").value.trim();
  const brand = $("#product-brand").value.trim();
  const denomination = Number($("#product-denomination").value);
  const price = Number($("#product-price").value);
  const image = $("#product-image").value.trim();
  const orderValue = Number($("#product-order").value);

  if (name.length < 2 || name.length > 90 || brand.length < 1 || brand.length > 40) {
    setFeedback("Enter a product name (2–90 characters) and brand/category (1–40 characters).", true);
    return;
  }
  if (!Number.isFinite(denomination) || denomination <= 0 || denomination > 1000000 ||
      !Number.isFinite(price) || price < 0 || price > 1000000) {
    setFeedback("Enter a positive denomination and a non-negative listing price.", true);
    return;
  }
  if (image && !safeImageUrl(image)) {
    setFeedback("Image URL must be a valid HTTPS address.", true);
    return;
  }
  if (!Number.isInteger(orderValue) || Math.abs(orderValue) > 100000) {
    setFeedback("Display order must be a whole number between -100000 and 100000.", true);
    return;
  }

  const payload = {
    name,
    brand,
    denomination,
    price_usd: price,
    region: $("#product-region").value.trim() || "Global",
    description: $("#product-description").value.trim(),
    image_url: image || null,
    badge: $("#product-badge").value.trim() || "DIGITAL",
    stock_status: $("#product-stock").value,
    is_active: $("#product-active").checked,
    is_featured: $("#product-featured").checked,
    sort_order: orderValue
  };

  const id = $("#product-id").value;
  const button = $("#product-form button[type='submit']");
  button.disabled = true;
  setFeedback("Saving listing…");
  try {
    const result = id
      ? await supabase.from("products").update(payload).eq("id", id)
      : await supabase.from("products").insert(payload);
    if (result.error) {
      setFeedback("Save failed: " + result.error.message, true);
      return;
    }
    setFeedback("Listing saved.");
    setForm();
    await loadProducts();
  } catch (error) {
    setFeedback("Save failed: " + (error?.message || "Check your connection and try again."), true);
  } finally {
    button.disabled = false;
  }
}

async function deleteProduct(id) {
  if (!currentUser || !supabase) return;
  const product = products.find((item) => item.id === id);
  if (!product || !window.confirm('Delete "' + product.name + '"? This cannot be undone.')) return;

  try {
    const { error } = await supabase.from("products").delete().eq("id", id);
    if (error) {
      if (/foreign key|violates.*constraint/i.test(error.message)) {
        toast("This listing has gift-card stock or order history. Hide it instead of deleting it.");
      } else {
        toast("Delete failed: " + error.message);
      }
      return;
    }
    toast("Listing deleted.");
    await loadProducts();
    if ($("#product-id").value === id) setForm();
  } catch (error) {
    toast("Delete failed: " + (error?.message || "Check your connection and retry."));
  }
}


function inquiryStatusLabel(status) {
  return ({
    new: "New",
    in_review: "In review",
    responded: "Responded",
    closed: "Closed"
  })[status] || "Unknown";
}

function setInquiryFeedback(message, isError = false) {
  const node = $("#admin-inquiry-feedback");
  node.textContent = message;
  node.classList.toggle("error-text", isError);
}

function renderInquiries() {
  const host = $("#admin-inquiry-list");
  const total = $("#admin-inquiry-total");
  total.textContent = String(inquiries.length);

  if (!inquiries.length) {
    host.innerHTML = '<p class="inquiry-empty">No product enquiries yet.</p>';
    return;
  }

  const options = [
    ["new", "New"],
    ["in_review", "In review"],
    ["responded", "Responded"],
    ["closed", "Closed"]
  ];

  host.innerHTML = inquiries.map((row) => {
    const statusOptions = options.map(([value, label]) =>
      '<option value="' + value + '"' + (row.status === value ? " selected" : "") + '>' + label + '</option>'
    ).join("");
    const customer = row.customer_username
      ? "@" + row.customer_username
      : row.user_id;

    return '<article class="admin-inquiry-card">' +
      '<div class="admin-inquiry-card-top"><div><span class="panel-kicker">PRODUCT REQUEST</span><h3>' + escapeHtml(row.product_name) + '</h3></div>' +
      '<span class="inquiry-status ' + (row.status === "new" ? "status-new" : row.status === "in_review" ? "status-review" : row.status === "responded" ? "status-responded" : "status-closed") + '">' + inquiryStatusLabel(row.status) + '</span></div>' +
      '<p class="admin-inquiry-meta">' + escapeHtml(customer) + ' · ' + escapeHtml(row.user_id) + '</p>' +
      '<p class="admin-inquiry-meta">' + escapeHtml(row.product_region || "Global") + ' · ' + moneyCents(row.product_price_cents) + ' · ' + escapeHtml(dateText(row.created_at)) + '</p>' +
      '<div class="admin-inquiry-message">' + escapeHtml(row.customer_message) + '</div>' +
      '<div class="admin-inquiry-controls">' +
        '<label>Status<select data-inquiry-status="' + escapeHtml(row.id) + '">' + statusOptions + '</select></label>' +
        '<label>Reply to customer<textarea data-inquiry-reply="' + escapeHtml(row.id) + '" rows="2" maxlength="600" placeholder="Write a helpful update...">' + escapeHtml(row.admin_reply || "") + '</textarea></label>' +
        '<button class="button button-dark save-inquiry" data-inquiry-id="' + escapeHtml(row.id) + '" type="button">Save update ↗</button>' +
      '</div>' +
    '</article>';
  }).join("");

  host.querySelectorAll(".save-inquiry").forEach((button) => {
    button.addEventListener("click", () => updateInquiry(button.dataset.inquiryId));
  });
}

async function loadInquiries() {
  if (!currentUser || !supabase) return;
  const host = $("#admin-inquiry-list");
  host.innerHTML = '<p class="inquiry-empty">Loading enquiries…</p>';
  try {
    const { data, error } = await supabase
      .from("product_inquiries")
      .select("id,user_id,customer_username,product_name,product_region,product_price_cents,customer_message,status,admin_reply,created_at")
      .order("created_at", { ascending: false })
      .limit(100);

    if (error) {
      host.innerHTML = '<p class="inquiry-empty error-text">Could not load enquiries. Run supabase/product_inquiries.sql in Supabase SQL Editor, then refresh this page.</p>';
      setInquiryFeedback(error.message, true);
      return;
    }

    inquiries = Array.isArray(data) ? data : [];
    setInquiryFeedback(inquiries.length + (inquiries.length === 1 ? " enquiry loaded." : " enquiries loaded."));
    renderInquiries();
  } catch (error) {
    host.innerHTML = '<p class="inquiry-empty error-text">The enquiry service could not be reached. Check your connection and refresh.</p>';
    setInquiryFeedback(error?.message || "Could not load enquiries.", true);
  }
}

async function updateInquiry(id) {
  if (!currentUser || !supabase) return;
  const statusInput = document.querySelector('[data-inquiry-status="' + CSS.escape(id) + '"]');
  const replyInput = document.querySelector('[data-inquiry-reply="' + CSS.escape(id) + '"]');
  const button = document.querySelector('[data-inquiry-id="' + CSS.escape(id) + '"]');
  const status = statusInput?.value;
  const reply = replyInput?.value.trim() || "";

  if (!["new", "in_review", "responded", "closed"].includes(status)) {
    setInquiryFeedback("Choose a valid enquiry status.", true);
    return;
  }
  if (reply.length > 600) {
    setInquiryFeedback("Customer replies must be 600 characters or fewer.", true);
    return;
  }

  button.disabled = true;
  try {
    const { error } = await supabase
      .from("product_inquiries")
      .update({ status, admin_reply: reply })
      .eq("id", id);

    if (error) {
      setInquiryFeedback("Could not update the enquiry: " + error.message, true);
      return;
    }

    setInquiryFeedback("Enquiry updated. The customer can see the status and reply in their account.");
    await loadInquiries();
  } catch (error) {
    setInquiryFeedback("Could not update the enquiry: " + (error?.message || "Check your connection and retry."), true);
  } finally {
    button.disabled = false;
  }
}


function populateGiftStockProductSelect() {
  const select = $("#gift-stock-product");
  if (!select) return;
  const selected = select.value;
  select.innerHTML = '<option value="">Choose a product…</option>' + products.map((product) =>
    '<option value="' + escapeHtml(product.id) + '">' + escapeHtml(product.name) + (product.is_active ? "" : " (hidden)") + '</option>'
  ).join("");
  if (products.some((product) => product.id === selected)) select.value = selected;
}

function setGiftStockFeedback(message, isError = false) {
  const node = $("#gift-stock-feedback");
  node.textContent = message;
  node.classList.toggle("error-text", isError);
}

function renderGiftStockCounts(items) {
  const host = $("#gift-stock-counts");
  if (!host) return;
  if (!items.length) {
    host.innerHTML = '<p class="inquiry-empty">No product inventory found. Add product listings and stock codes to see counts.</p>';
    return;
  }
  host.innerHTML = items.map((item) =>
    '<article class="gift-stock-count-item">' +
      '<strong>' + escapeHtml(item.product_name) + '</strong>' +
      '<span><b>' + Number(item.available_count || 0) + '</b> available</span>' +
      '<span>' + Number(item.delivered_count || 0) + ' delivered</span>' +
    '</article>'
  ).join("");
}

async function loadGiftStockCounts() {
  if (!currentUser || !supabase) return;
  const host = $("#gift-stock-counts");
  host.innerHTML = '<p class="inquiry-empty">Loading inventory counts…</p>';
  try {
    const { data, error } = await supabase.functions.invoke("admin-inventory", {
      body: { action: "list" }
    });

    if (error || !Array.isArray(data?.items)) {
      host.innerHTML = '<p class="inquiry-empty error-text">Inventory endpoint is not ready. Deploy the admin-inventory Edge Function and run the wallet/inventory SQL migration.</p>';
      return;
    }
    renderGiftStockCounts(data.items);
  } catch {
    host.innerHTML = '<p class="inquiry-empty error-text">The inventory service could not be reached. Check your connection and refresh.</p>';
  }
}

async function addGiftStock(event) {
  event.preventDefault();
  if (!currentUser || !supabase) return;

  const productId = $("#gift-stock-product").value;
  const codes = $("#gift-stock-codes").value
    .split(/\r?\n/)
    .map((code) => code.trim())
    .filter(Boolean);

  if (!productId) {
    setGiftStockFeedback("Choose a product first.", true);
    return;
  }
  if (!codes.length || codes.length > 100) {
    setGiftStockFeedback("Paste between 1 and 100 gift-card codes, one per line.", true);
    return;
  }

  const button = $("#gift-stock-submit");
  button.disabled = true;
  setGiftStockFeedback("Encrypting and adding stock…");
  try {
    const { data, error } = await supabase.functions.invoke("admin-inventory", {
      body: { action: "add", productId, codes }
    });
    if (error || data?.error) {
      setGiftStockFeedback(data?.error || error?.message || "Could not add inventory.", true);
      return;
    }

    $("#gift-stock-codes").value = "";
    setGiftStockFeedback(
      Number(data.added || 0) + " codes added. " + Number(data.duplicatesSkipped || 0) + " duplicate codes skipped."
    );
    await loadGiftStockCounts();
  } catch (error) {
    setGiftStockFeedback(error?.message || "Could not add inventory.", true);
  } finally {
    button.disabled = false;
  }
}


function setWalletActivityFeedback(message, isError = false) {
  const node = $("#wallet-activity-feedback");
  node.textContent = message;
  node.classList.toggle("error-text", isError);
}

function topupStatusLabel(status) {
  return ({
    creating: "Creating",
    waiting: "Waiting",
    confirming: "Confirming",
    confirmed: "Confirmed",
    sending: "Settling",
    partially_paid: "Partial",
    finished: "Credited",
    failed: "Failed",
    refunded: "Refunded",
    expired: "Expired",
    provider_error: "Provider error"
  })[status] || "Unknown";
}

function renderWalletBalances(rows) {
  const host = $("#admin-customer-balances");
  if (!rows.length) {
    host.innerHTML = '<p class="inquiry-empty">No customer balances yet.</p>';
    return;
  }
  host.innerHTML = rows.map((row) =>
    '<article class="wallet-activity-item">' +
      '<strong>' + moneyCents(row.balance_cents) + '</strong>' +
      '<span>' + escapeHtml(row.user_id) + '</span>' +
      '<small>' + Number(row.entry_count || 0) + ' ledger entries · ' + escapeHtml(dateText(row.last_activity)) + '</small>' +
    '</article>'
  ).join("");
}

function renderTopupActivity(rows) {
  const host = $("#admin-topup-activity");
  if (!rows.length) {
    host.innerHTML = '<p class="inquiry-empty">No top-ups yet.</p>';
    return;
  }
  host.innerHTML = rows.map((row) =>
    '<article class="wallet-activity-item">' +
      '<strong>' + moneyCents(row.amount_cents) + ' · ' + escapeHtml(String(row.pay_currency || "").toUpperCase()) + '</strong>' +
      '<span>' + escapeHtml(topupStatusLabel(row.status)) + '</span>' +
      '<small>' + escapeHtml(row.user_id) + '</small>' +
      '<small>' + escapeHtml(dateText(row.created_at)) + '</small>' +
    '</article>'
  ).join("");
}

function renderOrderActivity(rows) {
  const host = $("#admin-order-activity");
  if (!rows.length) {
    host.innerHTML = '<p class="inquiry-empty">No purchases yet.</p>';
    return;
  }
  host.innerHTML = rows.map((row) =>
    '<article class="wallet-activity-item">' +
      '<strong>' + escapeHtml(row.product_name) + '</strong>' +
      '<span>' + moneyCents(row.total_cents) + ' · Qty ' + Number(row.quantity) + '</span>' +
      '<small>' + escapeHtml(row.user_id) + '</small>' +
      '<small>' + escapeHtml(dateText(row.created_at)) + '</small>' +
    '</article>'
  ).join("");
}

async function loadWalletActivity() {
  if (!currentUser || !supabase) return;
  try {
    const [balanceResult, topupResult, orderResult] = await Promise.all([
      supabase.rpc("admin_wallet_balances"),
      supabase.from("wallet_topups")
        .select("id,user_id,amount_cents,pay_currency,status,created_at")
        .order("created_at", { ascending: false })
        .limit(30),
      supabase.from("digital_orders")
        .select("id,user_id,product_name,quantity,total_cents,created_at")
        .order("created_at", { ascending: false })
        .limit(30)
    ]);

    const error = balanceResult.error || topupResult.error || orderResult.error;
    if (error) {
      setWalletActivityFeedback("Could not load wallet activity. Run supabase/wallet_and_inventory.sql and refresh. " + error.message, true);
      return;
    }

    renderWalletBalances(balanceResult.data || []);
    renderTopupActivity(topupResult.data || []);
    renderOrderActivity(orderResult.data || []);
    setWalletActivityFeedback("Balances are read-only. Verified top-ups and completed purchases are shown below.");
  } catch (error) {
    setWalletActivityFeedback("Wallet activity could not be reached. Check your connection and refresh. " + (error?.message || ""), true);
  }
}

function toast(message) {
  const node = $("#toast");
  node.textContent = message;
  node.classList.add("show");
  window.setTimeout(() => node.classList.remove("show"), 3400);
}

async function signOut() {
  if (!supabase) return;
  try {
    const { error } = await supabase.auth.signOut();
    if (error) toast("Sign-out failed: " + error.message);
  } catch (error) {
    toast("Sign-out failed: " + (error?.message || "Check your connection and retry."));
  }
}

$("#telegram-login").addEventListener("click", beginLogin);
$("#product-form").addEventListener("submit", saveProduct);
$("#cancel-edit").addEventListener("click", () => setForm());
$("#refresh-products").addEventListener("click", loadProducts);
$("#refresh-admin-inquiries").addEventListener("click", loadInquiries);
$("#gift-stock-form").addEventListener("submit", addGiftStock);
$("#refresh-gift-stock").addEventListener("click", loadGiftStockCounts);
$("#refresh-wallet-activity").addEventListener("click", loadWalletActivity);
$("#sign-out").addEventListener("click", signOut);

if (!supabase || !isSupabaseConfigured()) {
  $("#telegram-login").disabled = true;
  showAuth("Add the Supabase project URL and public anon/publishable key in assets/js/config.js, then configure Telegram OIDC.", true);
} else {
  supabase.auth.getSession().then(async ({ data, error }) => {
    if (error) {
      showAuth("Could not check sign-in: " + error.message, true);
      return;
    }
    if (data.session?.user) await checkAdmin(data.session.user);
    else showAuth("Connect your approved Telegram account to open the product manager.");
  });

  supabase.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_IN" && session?.user) window.setTimeout(() => checkAdmin(session.user), 0);
    if (event === "SIGNED_OUT") showAuth("You have signed out.");
  });
}

setForm();