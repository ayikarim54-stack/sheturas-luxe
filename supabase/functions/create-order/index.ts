// Creates a pending order using prices from the database, then starts a Paystack payment.
// Secrets needed: PAYSTACK_SECRET_KEY, SITE_URL (your shop's address, e.g. https://yourshop.com)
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
    const { items, customer } = await req.json();
    if (!Array.isArray(items) || items.length === 0 || items.length > 50) return json({ error: "Your bag is empty." }, 400);

    const c = customer ?? {};
    const clean = (v: unknown, n: number) => String(v ?? "").trim().slice(0, n);
    const name = clean(c.name, 120), phone = clean(c.phone, 30), email = clean(c.email, 160).toLowerCase();
    const region = clean(c.region, 60), address = clean(c.address, 300), notes = clean(c.notes, 500);
    if (!name || !phone || !address) return json({ error: "Please fill in your name, phone and address." }, 400);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "Please enter a valid email address." }, 400);

    const secret = Deno.env.get("PAYSTACK_SECRET_KEY");
    if (!secret) return json({ error: "Payments are not set up yet. Please order on WhatsApp." }, 503);

    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const ids = [...new Set(items.map((i: { id: unknown }) => String(i.id)))];
    const { data: products, error } = await sb.from("products").select("id,name,price,stock,active").in("id", ids);
    if (error) throw error;
    const byId = new Map(products!.map((p) => [p.id, p]));

    const lines: Record<string, unknown>[] = [];
    const wanted = new Map<string, number>();
    let subtotal = 0;
    for (const it of items) {
      const p = byId.get(String(it.id));
      const qty = Math.floor(Number(it.qty));
      if (!p || !p.active) return json({ error: "An item in your bag is no longer available. Please refresh." }, 400);
      if (!(qty >= 1 && qty <= 20)) return json({ error: "Invalid quantity." }, 400);
      wanted.set(p.id, (wanted.get(p.id) ?? 0) + qty);
      if (wanted.get(p.id)! > p.stock) return json({ error: `Sorry, only ${p.stock} of “${p.name}” left.` }, 400);
      const price = Number(p.price);
      lines.push({ id: p.id, name: p.name, size: it.size ? clean(it.size, 40) : null, qty, price, line_total: +(price * qty).toFixed(2) });
      subtotal += price * qty;
    }

    const { data: settings } = await sb.from("store_settings").select("delivery_fee").eq("id", 1).maybeSingle();
    const delivery_fee = Number(settings?.delivery_fee ?? 0);
    subtotal = +subtotal.toFixed(2);
    const total = +(subtotal + delivery_fee).toFixed(2);
    const reference = `ORD-${Date.now().toString(36).toUpperCase()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;

    const { error: insErr } = await sb.from("orders").insert({
      reference, customer_name: name, phone, email, region, address, notes,
      items: lines, subtotal, delivery_fee, total, currency: "GHS", status: "pending",
    });
    if (insErr) throw insErr;

    const ps = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        email, reference, currency: "GHS",
        amount: Math.round(total * 100), // pesewas
        callback_url: Deno.env.get("SITE_URL"),
        metadata: { customer_name: name, phone },
      }),
    }).then((r) => r.json());

    if (!ps.status) {
      await sb.from("orders").update({ status: "cancelled" }).eq("reference", reference);
      return json({ error: ps.message || "Could not start payment. Please try again." }, 502);
    }
    return json({ reference, authorization_url: ps.data.authorization_url });
  } catch (e) {
    console.error(e);
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
});
