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
    if (!providerResponse.ok || !providerData.payment_id || !providerData.pay_address || !providerData.pay_amount) {
      await service.from("wallet_topups").update({ status: "provider_error" }).eq("id", topupId);
      return jsonResponse({
        error: providerData.message || "The provider could not create a payment. Check the selected coin and minimum payment.",
      }, 502);
    }

    const { error: updateError } = await service
      .from("wallet_topups")
      .update({
        status: "waiting",
        provider_payment_id: String(providerData.payment_id),
        pay_address: String(providerData.pay_address),
        pay_amount: String(providerData.pay_amount),
        expiration_estimate_date: providerData.expiration_estimate_date || null,
      })
      .eq("id", topupId);

    if (updateError) {
      return jsonResponse({ error: "Payment was created but its details could not be saved. Contact support with top-up ID " + topupId }, 500);
    }

    return jsonResponse({
      topupId,
      providerPaymentId: String(providerData.payment_id),
      amountCents,
      payCurrency,
      payAmount: String(providerData.pay_amount),
      payAddress: String(providerData.pay_address),
      expiresAt: providerData.expiration_estimate_date || null,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unexpected top-up error";
    const status = /authentication/i.test(message) ? 401 : 400;
    return jsonResponse({ error: message }, status);
  }
});
