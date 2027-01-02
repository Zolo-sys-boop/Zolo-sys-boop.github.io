import { getCaller, jsonResponse, serviceClient } from "../_shared/auth.ts";

const allowedCurrencies = new Set(["btc", "ltc", "xmr"]);

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  } });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  try {
    const { client } = await getCaller(req);
    const body = await req.json();
    const amountCents = Number(body?.amountCents);
    const payCurrency = String(body?.payCurrency ?? "").toLowerCase();
    if (!Number.isSafeInteger(amountCents) || amountCents < 1000 || amountCents > 100000) {
      return jsonResponse({ error: "Top-ups must be between $10.00 and $1,000.00" }, 400);
    }
    if (!allowedCurrencies.has(payCurrency)) {
      return jsonResponse({ error: "Choose BTC, LTC or XMR" }, 400);
    }

    const { data: topupId, error: intentError } = await client.rpc("create_wallet_topup_intent", {
      p_amount_cents: amountCents,
      p_pay_currency: payCurrency,
    });
    if (intentError || !topupId) {
      return jsonResponse({ error: intentError?.message ?? "Could not create top-up request" }, 400);
    }

    const service = serviceClient();
    const apiKey = Deno.env.get("NOWPAYMENTS_API_KEY") ?? "";
    if (!apiKey) {
      await service.from("wallet_topups").update({ status: "provider_error" }).eq("id", topupId);
      return jsonResponse({ error: "Crypto payment provider is not configured. Contact store support." }, 503);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const callbackUrl = supabaseUrl.replace(/\/+$/, "") + "/functions/v1/nowpayments-ipn";
    const requestBody = {
      price_amount: Number((amountCents / 100).toFixed(2)),
      price_currency: "usd",
      pay_currency: payCurrency,
      ipn_callback_url: callbackUrl,
      order_id: topupId,
      order_description: "KARDMARKET account top-up " + topupId,
      is_fixed_rate: true,
      is_fee_paid_by_user: false,
    };

    let providerResponse: Response;
    try {
      providerResponse = await fetch("https://api.nowpayments.io/v1/payment", {
        method: "POST",
        headers: { "x-api-key": apiKey, "Content-Type": "application/json" },
        body: JSON.stringify(requestBody),
      });
    } catch {
      await service.from("wallet_topups").update({ status: "provider_error" }).eq("id", topupId);
      return jsonResponse({ error: "Could not reach the crypto payment provider. Please try again." }, 502);
    }

    const providerData = await providerResponse.json().catch(() => ({}));
    if (!providerResponse.ok || !providerData.payment_id || !providerData.pay_address) {
      await service.from("wallet_topups").update({ status: "provider_error" }).eq("id", topupId);
      return jsonResponse({
        error: providerData.message || "The provider could not create a payment. Check the selected coin and minimum payment.",
      }, 502);
    }

    const paymentId = String(providerData.payment_id);
    const { error: savePaymentError } = await service
      .from("wallet_topups")
      .update({
        provider_payment_id: paymentId,
        pay_address: String(providerData.pay_address),
        pay_amount: providerData.pay_amount ? String(providerData.pay_amount) : null,
        expiration_estimate_date: providerData.expiration_estimate_date || null,
      })
      .eq("id", topupId)
      .is("provider_payment_id", null);

    if (savePaymentError) {
      return jsonResponse({ error: "Payment was created but its details could not be saved. Contact support with top-up ID " + topupId }, 500);
    }

    // Only move a newly-created request to waiting. A very fast callback may
    // already have advanced the top-up to confirming or finished.
    await service.from("wallet_topups")
      .update({ status: "waiting" })
      .eq("id", topupId)
      .eq("status", "creating");

    // Retrieve the provider's authoritative payment snapshot and exact pay amount.
    const detailsResponse = await fetch("https://api.nowpayments.io/v1/payment/" + encodeURIComponent(paymentId), {
      headers: { "x-api-key": apiKey },
      signal: AbortSignal.timeout(1800),
    });
    if (!detailsResponse.ok) {
      return jsonResponse({ error: "Payment was created, but its exact amount could not be verified yet. Refresh top-up history or contact support with ID " + topupId }, 502);
    }

    const details = await detailsResponse.json();
    const payAmount = details.pay_amount ?? providerData.pay_amount;
    if (!payAmount ||
        String(details.payment_id ?? "") !== paymentId ||
        String(details.order_id ?? "") !== topupId ||
        String(details.price_currency ?? "").toLowerCase() !== "usd" ||
        Math.round(Number(details.price_amount) * 100) !== amountCents ||
        String(details.pay_currency ?? "").toLowerCase() !== payCurrency ||
        String(details.pay_address ?? providerData.pay_address) !== String(providerData.pay_address)) {
      return jsonResponse({ error: "Payment was created, but its provider details did not match the request. Contact support with ID " + topupId }, 502);
    }

    await service.from("wallet_topups")
      .update({
        pay_amount: String(payAmount),
        expiration_estimate_date: details.expiration_estimate_date || providerData.expiration_estimate_date || null,
      })
      .eq("id", topupId)
      .neq("status", "finished");

    return jsonResponse({
      topupId,
      providerPaymentId: paymentId,
      amountCents,
      payCurrency,
      payAmount: String(payAmount),
      payAddress: String(providerData.pay_address),
      expiresAt: details.expiration_estimate_date || providerData.expiration_estimate_date || null,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unexpected top-up error";
    const status = /authentication/i.test(message) ? 401 : 400;
    return jsonResponse({ error: message }, status);
  }
});
