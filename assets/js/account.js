import { CONFIG, isSupabaseConfigured } from "./config.js";
import { getSupabase } from "./supabase.js";

const supabase = getSupabase();
const signedOutPanel = document.getElementById("signed-out-panel");
const dashboard = document.getElementById("account-dashboard");
const loginButton = document.getElementById("telegram-login");
const authMessage = document.getElementById("auth-message");
const signOutButton = document.getElementById("sign-out");
const inquiryList = document.getElementById("customer-inquiry-list");
const refreshInquiriesButton = document.getElementById("refresh-customer-inquiries");
const topupForm = document.getElementById("wallet-topup-form");
const topupPayment = document.getElementById("topup-payment");
const topupFeedback = document.getElementById("topup-feedback");
const topupSubmit = document.getElementById("topup-submit");
const topupHistory = document.getElementById("wallet-topup-history");
const orderHistory = document.getElementById("digital-order-history");

const escapeHtml = (value = "") => String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (cents) => new Intl.NumberFormat(undefined, { style: "currency", currency: "USD" }).format((Number(cents) || 0) / 100);
const dateText = (value) => value ? new Date(value).toLocaleString() : "—";

function setMessage(message, isError = false) {
  if (!authMessage) return;
  authMessage.textContent = message;
  authMessage.classList.toggle("error-text", isError);
}

function displayName(user) {
  const meta = user.user_metadata || {};
  const fullName = [meta.given_name, meta.family_name].filter(Boolean).join(" ");
  return meta.name || fullName || meta.preferred_username || meta.username || "Telegram user";
}

function inquiryStatus(status) {
  const labels = {
    new: ["New", "status-new"],
    in_review: ["In review", "status-review"],
    responded: ["Reply sent", "status-responded"],
    closed: ["Closed", "status-closed"]
  };
  return labels[status] || ["Unknown", "status-closed"];
}

function renderInquiries(rows) {
  if (!inquiryList) return;
  if (!rows.length) {
    inquiryList.innerHTML = '<p class="inquiry-empty">You have not sent any product enquiries yet.</p>';
    return;
  }

  inquiryList.innerHTML = rows.map((row) => {
    const [label, statusClass] = inquiryStatus(row.status);
    return '<article class="customer-inquiry-item">' +
      '<div class="customer-inquiry-top"><strong>' + escapeHtml(row.product_name) + '</strong><span class="inquiry-status ' + statusClass + '">' + label + '</span></div>' +
      '<p class="customer-inquiry-meta">' + escapeHtml(row.product_region || "Global") + ' · ' + money(row.product_price_cents) + ' · ' + escapeHtml(dateText(row.created_at)) + '</p>' +
      '<p class="customer-inquiry-message">' + escapeHtml(row.customer_message) + '</p>' +
      (row.admin_reply ? '<div class="customer-inquiry-reply"><strong>Store reply</strong><p>' + escapeHtml(row.admin_reply) + '</p></div>' : '') +
    '</article>';
  }).join("");
}

async function loadInquiries() {
  if (!supabase || !inquiryList) return;
  inquiryList.innerHTML = '<p class="inquiry-empty">Loading your enquiries…</p>';
  try {
    const { data, error } = await supabase
      .from("product_inquiries")
      .select("id,product_name,product_region,product_price_cents,customer_message,status,admin_reply,created_at")
      .order("created_at", { ascending: false })
      .limit(50);

    if (error) {
      inquiryList.innerHTML = '<p class="inquiry-empty error-text">Could not load enquiries. The product enquiry migration may not be installed.</p>';
      return;
    }
    renderInquiries(Array.isArray(data) ? data : []);
  } catch {
    inquiryList.innerHTML = '<p class="inquiry-empty error-text">The enquiry service could not be reached. Check your connection and refresh.</p>';
  }
}

function setTopupFeedback(message, isError = false) {
  if (!topupFeedback) return;
  topupFeedback.textContent = message;
  topupFeedback.classList.toggle("error-text", isError);
}

function topupStatus(status) {
  const labels = {
    creating: "Creating",
    waiting: "Waiting for payment",
    confirming: "Confirming",
    confirmed: "Confirmed",
    sending: "Settling",
    partially_paid: "Partially paid",
    finished: "Credited",
    failed: "Failed",
    refunded: "Refunded",
    expired: "Expired",
    provider_error: "Provider error"
  };
  return labels[status] || "Unknown";
}

function showTopupPaymentDetails(row) {
  if (!row?.pay_address || !row?.pay_amount) return;
  document.getElementById("topup-pay-amount").textContent = String(row.pay_amount);
  document.getElementById("topup-pay-currency").textContent = String(row.pay_currency || "").toUpperCase();
  document.getElementById("topup-pay-address").textContent = row.pay_address;
  document.getElementById("topup-reference").textContent = "Top-up " + row.id + " · USD credit " + money(row.amount_cents);
  topupPayment.classList.remove("hidden");
  setTopupFeedback("This payment is " + topupStatus(row.status).toLowerCase() + ". Your balance changes only after verified completion.");
  topupPayment.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function renderTopups(rows) {
  if (!topupHistory) return;
  if (!rows.length) {
    topupHistory.innerHTML = '<p class="inquiry-empty">No top-ups yet.</p>';
    return;
  }
  topupHistory.innerHTML = rows.map((row) => {
    const canPay = ["waiting", "confirming", "confirmed", "sending", "partially_paid"].includes(row.status) && row.pay_address && row.pay_amount;
    return '<article class="wallet-history-item">' +
      '<div><strong>' + money(row.amount_cents) + '</strong><span>' + escapeHtml(String(row.pay_currency || "").toUpperCase()) + '</span></div>' +
      '<span class="wallet-history-status">' + escapeHtml(topupStatus(row.status)) + '</span>' +
      '<small>' + escapeHtml(dateText(row.created_at)) + '</small>' +
      (canPay ? '<button class="text-button show-topup-payment" data-topup-id="' + escapeHtml(row.id) + '" type="button">Show payment details</button>' : '') +
    '</article>';
  }).join("");

  topupHistory.querySelectorAll(".show-topup-payment").forEach((button) => {
    button.addEventListener("click", () => {
      const row = rows.find((item) => item.id === button.dataset.topupId);
      if (row) showTopupPaymentDetails(row);
    });
  });
}

function renderCodes(codes) {
  return codes.map((item) =>
    '<article class="delivered-code">' +
      '<span>GIFT CARD ' + escapeHtml(item.item ?? "") + '</span>' +
      '<strong>' + escapeHtml(item.productName) + '</strong>' +
      '<code>' + escapeHtml(item.code) + '</code>' +
      '<button type="button" class="text-button copy-account-code" data-code="' + escapeHtml(item.code) + '">Copy code</button>' +
    '</article>'
  ).join("");
}

async function revealOrder(orderId, output) {
  output.classList.remove("hidden");
  output.innerHTML = '<p class="inquiry-empty">Retrieving your code…</p>';
  try {
    const { data, error } = await supabase.functions.invoke("reveal-order-codes", {
      body: { orderId }
    });
    if (error || !Array.isArray(data?.codes) || !data.codes.length) {
      output.innerHTML = '<p class="inquiry-empty error-text">Code could not be revealed. Refresh and try again, or contact support with this order ID.</p>';
      return;
    }
    output.innerHTML = renderCodes(data.codes);
  } catch {
    output.innerHTML = '<p class="inquiry-empty error-text">The code service could not be reached. Check your connection and try again.</p>';
  }
}

function renderOrders(rows) {
  if (!orderHistory) return;
  if (!rows.length) {
    orderHistory.innerHTML = '<p class="inquiry-empty">No purchases yet.</p>';
    return;
  }

  orderHistory.innerHTML = rows.map((row) =>
    '<article class="digital-order-item">' +
      '<div class="digital-order-top"><div><strong>' + escapeHtml(row.product_name) + '</strong><span>Quantity ' + Number(row.quantity) + ' · ' + money(row.total_cents) + '</span></div><span class="inquiry-status status-responded">Delivered</span></div>' +
      '<p class="customer-inquiry-meta">' + escapeHtml(dateText(row.created_at)) + ' · Order ' + escapeHtml(row.id) + '</p>' +
      '<button class="text-button view-order-codes" data-order-id="' + escapeHtml(row.id) + '" type="button">View codes ↗</button>' +
      '<div class="order-code-output hidden" id="order-codes-' + escapeHtml(row.id) + '"></div>' +
    '</article>'
  ).join("");

  orderHistory.querySelectorAll(".view-order-codes").forEach((button) => {
    button.addEventListener("click", () => {
      const output = document.getElementById("order-codes-" + button.dataset.orderId);
      revealOrder(button.dataset.orderId, output);
    });
  });
}

async function loadWalletData() {
  if (!supabase) return;

  const balanceNode = document.getElementById("wallet-balance");
  try {
    const { data: balance, error: balanceError } = await supabase.rpc("wallet_my_balance_cents");
    if (balanceNode) balanceNode.textContent = balanceError ? "Unavailable" : money(balance);

    const [topupResult, orderResult] = await Promise.all([
      supabase.from("wallet_topups")
        .select("id,amount_cents,pay_currency,status,pay_amount,pay_address,expiration_estimate_date,created_at")
        .order("created_at", { ascending: false })
        .limit(20),
      supabase.from("digital_orders")
        .select("id,product_name,quantity,total_cents,status,created_at")
        .order("created_at", { ascending: false })
        .limit(30)
    ]);

    if (topupResult.error) {
      if (topupHistory) topupHistory.innerHTML = '<p class="inquiry-empty error-text">Top-up history is unavailable. The wallet migration may not be installed.</p>';
    } else renderTopups(topupResult.data || []);

    if (orderResult.error) {
      if (orderHistory) orderHistory.innerHTML = '<p class="inquiry-empty error-text">Order history is unavailable. The wallet and inventory migration may not be installed.</p>';
    } else renderOrders(orderResult.data || []);
  } catch {
    if (balanceNode) balanceNode.textContent = "Unavailable";
    if (topupHistory) topupHistory.innerHTML = '<p class="inquiry-empty error-text">Account data could not be reached. Check your connection and refresh.</p>';
    if (orderHistory) orderHistory.innerHTML = '<p class="inquiry-empty error-text">Account data could not be reached. Check your connection and refresh.</p>';
  }
}

async function invokeErrorMessage(error, data, fallback) {
  if (data?.error) return String(data.error);
  if (error?.context && typeof error.context.json === "function") {
    try {
      const body = await error.context.json();
      if (body?.error) return String(body.error);
      if (body?.message) return String(body.message);
    } catch {
      return error.message || fallback;
    }
  }
  return error?.message || fallback;
}

async function createTopup(event) {
  event.preventDefault();
  if (!supabase || !topupSubmit) return;

  const amount = Number(document.getElementById("topup-amount").value);
  const payCurrency = document.getElementById("topup-currency").value;
  if (!Number.isFinite(amount) || amount < 10 || amount > 1000) {
    setTopupFeedback("Enter an amount between $10 and $1,000.", true);
    return;
  }

  topupSubmit.disabled = true;
  setTopupFeedback("Creating your payment request…");
  topupPayment.classList.add("hidden");

  try {
    const { data, error } = await supabase.functions.invoke("create-topup", {
      body: { amountCents: Math.round(amount * 100), payCurrency }
    });

    if (error || !data?.payAddress || !data?.payAmount) {
      setTopupFeedback(await invokeErrorMessage(error, data, "The payment request could not be created."), true);
      return;
    }

    document.getElementById("topup-pay-amount").textContent = data.payAmount;
    document.getElementById("topup-pay-currency").textContent = String(data.payCurrency).toUpperCase();
    document.getElementById("topup-pay-address").textContent = data.payAddress;
    document.getElementById("topup-reference").textContent = "Top-up " + data.topupId + " · USD credit " + money(data.amountCents);
    topupPayment.classList.remove("hidden");
    setTopupFeedback("Payment request created. Your balance will update automatically after verified completion.");
    await loadWalletData();
  } catch (error) {
    setTopupFeedback(error?.message || "Could not create the payment request.", true);
  } finally {
    topupSubmit.disabled = false;
  }
}

async function copyTopupAddress() {
  const address = document.getElementById("topup-pay-address")?.textContent || "";
  if (!address) return;
  try {
    await navigator.clipboard.writeText(address);
    document.getElementById("copy-topup-address").textContent = "Copied";
  } catch {
    setTopupFeedback("Copy is unavailable in this browser. Select the address and copy it manually.", true);
  }
}

function showSignedOut(message, isError = false) {
  if (dashboard) dashboard.classList.add("hidden");
  if (signedOutPanel) signedOutPanel.classList.remove("hidden");
  setMessage(message, isError);
}

function showAccount(user) {
  if (signedOutPanel) signedOutPanel.classList.add("hidden");
  if (dashboard) dashboard.classList.remove("hidden");
  const meta = user.user_metadata || {};
  const name = document.getElementById("account-name");
  const username = document.getElementById("account-username");
  if (name) name.textContent = displayName(user);
  if (username) username.textContent = meta.preferred_username || meta.username ? "@" + (meta.preferred_username || meta.username) : "Signed in with Telegram";
  loadInquiries();
  loadWalletData();
}

async function beginLogin() {
  if (!supabase || !isSupabaseConfigured()) {
    setMessage("Store sign-in is not configured. The owner must check assets/js/config.js and the Telegram OIDC provider.", true);
    return;
  }

  loginButton.disabled = true;
  setMessage("Connecting to Telegram…");
  const redirectTo = window.location.origin + window.location.pathname;
  try {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: CONFIG.TELEGRAM_PROVIDER,
      options: { redirectTo, scopes: "openid profile" }
    });
    if (error) throw error;
  } catch (error) {
    loginButton.disabled = false;
    setMessage("Telegram sign-in could not start: " + (error?.message || "Check your connection and try again."), true);
  }
}

if (!supabase || !isSupabaseConfigured()) {
  if (loginButton) loginButton.disabled = true;
  showSignedOut("Store setup is incomplete. The owner must configure Supabase before sign-in can work.", true);
} else {
  if (loginButton) loginButton.addEventListener("click", beginLogin);
  if (refreshInquiriesButton) refreshInquiriesButton.addEventListener("click", loadInquiries);
  document.getElementById("refresh-wallet")?.addEventListener("click", loadWalletData);
  document.getElementById("refresh-orders")?.addEventListener("click", loadWalletData);
  topupForm?.addEventListener("submit", createTopup);
  document.getElementById("copy-topup-address")?.addEventListener("click", copyTopupAddress);

  document.addEventListener("click", async (event) => {
    const button = event.target.closest(".copy-account-code");
    if (!button) return;
    try {
      await navigator.clipboard.writeText(button.dataset.code || "");
      button.textContent = "Copied";
    } catch {
      button.textContent = "Select and copy";
    }
  });

  supabase.auth.onAuthStateChange((event, session) => {
    if (session?.user) showAccount(session.user);
    else if (event === "SIGNED_OUT") showSignedOut("You have signed out. Sign in with Telegram to continue.");
  });

  const { data, error } = await supabase.auth.getSession();
  if (error) showSignedOut("We could not check your sign-in: " + error.message, true);
  else if (data.session?.user) showAccount(data.session.user);
  else showSignedOut("Sign in with Telegram to open your customer account.");
}

if (signOutButton && supabase) {
  signOutButton.addEventListener("click", async () => {
    signOutButton.disabled = true;
    const { error } = await supabase.auth.signOut();
    signOutButton.disabled = false;
    if (error) setMessage("Sign-out failed: " + error.message, true);
  });
}

window.setInterval(() => {
  if (document.visibilityState === "visible" && !dashboard?.classList.contains("hidden")) {
    loadWalletData();
  }
}, 30000);
