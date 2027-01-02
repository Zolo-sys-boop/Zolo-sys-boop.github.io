import { getCaller, jsonResponse, requireAdmin, serviceClient } from "../_shared/auth.ts";
import { encryptGiftCode } from "../_shared/gift-codes.ts";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  } });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  try {
    const { user, client } = await getCaller(req);
    await requireAdmin(client);

    const body = await req.json();
    const action = String(body?.action ?? "");
    const service = serviceClient();

    if (action === "list") {
      const { data, error } = await service.rpc("admin_gift_card_stock_counts");
      if (error) throw new Error(error.message);
      return jsonResponse({ items: data ?? [] });
    }

    if (action === "add") {
      const productId = String(body?.productId ?? "");
      const rawCodes = Array.isArray(body?.codes) ? body.codes : [];
      if (!uuidPattern.test(productId)) return jsonResponse({ error: "Choose a valid product" }, 400);
      if (rawCodes.length < 1 || rawCodes.length > 100) {
        return jsonResponse({ error: "Add between 1 and 100 codes per batch" }, 400);
      }

      const { data: product, error: productError } = await service
        .from("products")
        .select("id")
        .eq("id", productId)
        .maybeSingle();
      if (productError || !product) return jsonResponse({ error: "Product not found" }, 404);

      const codes = rawCodes.map((value: unknown) => String(value ?? "").trim());
      if (codes.some((code: string) => code.length < 6 || code.length > 200)) {
        return jsonResponse({ error: "Each code must be between 6 and 200 characters" }, 400);
      }

      const seen = new Set<string>();
      const rows = [];
      for (const code of codes) {
        const encrypted = await encryptGiftCode(code);
        if (seen.has(encrypted.code_fingerprint)) {
          return jsonResponse({ error: "The batch contains a duplicate code" }, 400);
        }
        seen.add(encrypted.code_fingerprint);
        rows.push({ product_id: productId, uploaded_by: user.id, ...encrypted });
      }

      const { data, error } = await service
        .from("gift_card_inventory")
        .upsert(rows, {
          onConflict: "product_id,code_fingerprint",
          ignoreDuplicates: true,
        })
        .select("id");

      if (error) throw new Error(error.message);
      const added = data?.length ?? 0;
      return jsonResponse({
        added,
        duplicatesSkipped: codes.length - added,
      });
    }

    if (action === "void") {
      const inventoryId = String(body?.inventoryId ?? "");
      if (!uuidPattern.test(inventoryId)) return jsonResponse({ error: "Invalid inventory ID" }, 400);
      const { data, error } = await service
        .from("gift_card_inventory")
        .update({ status: "void" })
        .eq("id", inventoryId)
        .eq("status", "available")
        .select("id")
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!data) return jsonResponse({ error: "Only available stock can be removed" }, 409);
      return jsonResponse({ removed: true });
    }

    return jsonResponse({ error: "Unknown action" }, 400);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unexpected inventory error";
    const status = /authentication|administrator/i.test(message) ? 401 : 400;
    return jsonResponse({ error: message }, status);
  }
});
