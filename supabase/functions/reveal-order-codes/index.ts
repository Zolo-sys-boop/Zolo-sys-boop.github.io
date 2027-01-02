import { getCaller, jsonResponse, serviceClient } from "../_shared/auth.ts";
import { decryptGiftCode } from "../_shared/gift-codes.ts";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  } });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  try {
    const { user } = await getCaller(req);
    const body = await req.json();
    const orderId = String(body?.orderId ?? "");
    if (!uuidPattern.test(orderId)) return jsonResponse({ error: "Invalid order ID" }, 400);

    const service = serviceClient();
    const { data: order, error: orderError } = await service
      .from("digital_orders")
      .select("id,user_id,product_name,quantity,status")
      .eq("id", orderId)
      .maybeSingle();

    if (orderError) throw new Error(orderError.message);
    if (!order || order.user_id !== user.id || order.status !== "delivered") {
      return jsonResponse({ error: "Order not found or not available to this account" }, 404);
    }

    const { data: stock, error: stockError } = await service
      .from("gift_card_inventory")
      .select("id,code_ciphertext,code_iv")
      .eq("order_id", orderId)
      .eq("delivered_to", user.id)
      .eq("status", "delivered")
      .order("created_at", { ascending: true });

    if (stockError) throw new Error(stockError.message);
    if (!stock || stock.length !== order.quantity) {
      return jsonResponse({ error: "The delivery record is incomplete. Contact store support with your order ID." }, 409);
    }

    const codes = await Promise.all(stock.map(async (item, index) => ({
      item: index + 1,
      productName: order.product_name,
      code: await decryptGiftCode(item.code_ciphertext, item.code_iv),
    })));

    return jsonResponse({ orderId, codes });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unexpected delivery error";
    const status = /authentication/i.test(message) ? 401 : 400;
    return jsonResponse({ error: message }, status);
  }
});
