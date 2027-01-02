import { jsonResponse, serviceClient } from "../_shared/auth.ts";

function sortObjectDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortObjectDeep);
  if (value && typeof value === "object") {
    const input = value as Record<string, unknown>;
    const output: Record<string, unknown> = {};
    for (const key of Object.keys(input).sort()) output[key] = sortObjectDeep(input[key]);
    return output;
  }
  return value;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function constantTimeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let index = 0; index < left.length; index++) diff |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return diff === 0;
}

async function verifySignature(payload: unknown, received: string, secret: string): Promise<boolean> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-512" },
    false,
    ["sign"],
  );
  const message = JSON.stringify(sortObjectDeep(payload));
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return constantTimeEqual(toHex(new Uint8Array(digest)).toLowerCase(), received.trim().toLowerCase());
}

const allowedStatuses = new Set([
  "waiting", "confirming", "confirmed", "sending", "partially_paid", "failed", "refunded", "expired",
]);

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  try {
    const secret = Deno.env.get("NOWPAYMENTS_IPN_SECRET") ?? "";
    const apiKey = Deno.env.get("NOWPAYMENTS_API_KEY") ?? "";
    if (!secret || !apiKey) return jsonResponse({ error: "IPN is not configured" }, 503);

    const signature = req.headers.get("x-nowpayments-sig") ?? "";
    const payload = await req.json();
    if (!signature || !(await verifySignature(payload, signature, secret))) {
      return jsonResponse({ error: "Invalid IPN signature" }, 401);
    }

    const paymentId = String(payload?.payment_id ?? "");
    const orderId = String(payload?.order_id ?? "");
    if (!paymentId || !orderId) return jsonResponse({ error: "Missing payment identifiers" }, 400);

    const service = serviceClient();
    const { data: topup, error: topupError } = await service
      .from("wallet_topups")
      .select("id,amount_cents,pay_currency,provider_payment_id,status")
      .eq("id", orderId)
      .maybeSingle();

    if (topupError) throw new Error(topupError.message);
    if (!topup) return jsonResponse({ error: "Payment does not match a known top-up" }, 404);
    if (topup.provider_payment_id && String(topup.provider_payment_id) !== paymentId) {
      return jsonResponse({ error: "Payment ID does not match this top-up" }, 409);
    }

    const providerCheck = await fetch("https://api.nowpayments.io/v1/payment/" + encodeURIComponent(paymentId), {
      headers: { "x-api-key": apiKey },
      signal: AbortSignal.timeout(1800),
    });
    if (!providerCheck.ok) return jsonResponse({ error: "Could not verify payment with provider" }, 502);

    const verified = await providerCheck.json();
    if (String(verified.payment_id ?? "") !== paymentId ||
        String(verified.order_id ?? "") !== orderId) {
      return jsonResponse({ error: "Provider payment identifiers do not match" }, 409);
    }

    // A callback can arrive before create-topup finishes saving the provider ID.
    // The provider's independently fetched order_id binds it to this intent.
    if (!topup.provider_payment_id) {
      const { error: bindError } = await service.from("wallet_topups")
        .update({ provider_payment_id: paymentId, pay_address: verified.pay_address || null, pay_amount: verified.pay_amount || null })
        .eq("id", orderId)
        .is("provider_payment_id", null);
      if (bindError) return jsonResponse({ error: "Could not bind provider payment to top-up" }, 502);
    }

    const providerStatus = String(verified.payment_status ?? "").toLowerCase();
    if (providerStatus !== "finished") {
      if (allowedStatuses.has(providerStatus) && topup.status !== "finished") {
        await service.from("wallet_topups")
          .update({ status: providerStatus, updated_at: new Date().toISOString() })
          .eq("id", orderId);
      }
      return jsonResponse({ received: true, credited: false, status: providerStatus });
    }

    const { error: creditError } = await service.rpc("credit_verified_wallet_topup", {
      p_topup_id: orderId,
      p_payment_id: paymentId,
      p_payment_status: providerStatus,
      p_price_amount: verified.price_amount,
      p_price_currency: verified.price_currency,
      p_pay_currency: verified.pay_currency,
      p_outcome_amount: verified.outcome_amount ?? null,
      p_outcome_currency: verified.outcome_currency ?? null,
    });

    if (creditError) return jsonResponse({ error: "Payment verification did not match the top-up record" }, 409);
    return jsonResponse({ received: true, credited: true, status: "finished" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unexpected IPN error";
    return jsonResponse({ error: message }, 500);
  }
});
