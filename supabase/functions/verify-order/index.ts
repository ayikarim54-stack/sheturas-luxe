// Confirms a payment with Paystack, marks the order paid and reduces stock (only once).
// Secret needed: PAYSTACK_SECRET_KEY
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const { reference } = await req.json();
    if (typeof reference !== "string" || !reference || reference.length > 80) return json({ error: "Invalid reference" }, 400);

    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: order } = await sb.from("orders").select("id,status,total,currency,items").eq("reference", reference).maybeSingle();
    if (!order) return json({ status: "not_found", reference }, 404);
    if (order.status !== "pending") return json({ status: order.status, reference });

    const ps = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
      headers: { Authorization: `Bearer ${Deno.env.get("PAYSTACK_SECRET_KEY")}` },
    }).then((r) => r.json());

    const d = ps?.data;
    const ok = ps?.status && d?.status === "success" &&
      d.amount === Math.round(Number(order.total) * 100) && d.currency === order.currency;
    if (!ok) return json({ status: "pending", paystack_status: d?.status ?? "unknown", reference });

    // Only the first successful check flips pending → paid, so stock is reduced once.
    const { data: updated } = await sb.from("orders")
      .update({ status: "paid", paid_at: new Date().toISOString() })
      .eq("id", order.id).eq("status", "pending").select("id").maybeSingle();

    if (updated) {
      for (const it of order.items as { id: string; qty: number }[]) {
        await sb.rpc("decrement_stock", { p_id: it.id, p_qty: it.qty });
      }
    }
    return json({ status: "paid", reference });
  } catch (e) {
    console.error(e);
    return json({ error: "Could not verify payment" }, 500);
  }
});
