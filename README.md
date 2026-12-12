# Your shop — setup guide

You get a storefront and an admin page in **one file** (`index.html`), with Supabase for the database, photos and admin login, and Paystack for MoMo and card payments.

- **Shop:** `yourdomain.com/`
- **Admin:** `yourdomain.com/#admin`

If you open `index.html` before adding your Supabase keys, it runs in **demo mode**. In demo mode, any email and password let you into the admin, and everything is saved only in that browser. Use it to try the site out.

---

## 1. Supabase (about 10 minutes)

1. Create a new project at supabase.com. Use a separate project from Blakkstone so the data stays apart.
2. Open **SQL Editor**, paste all of `supabase-setup.sql` and click **Run**. This creates the products, orders and settings tables, the photo bucket and the security rules.
3. Go to **Authentication → Users → Add user** and create your admin login (email and password).
4. Back in the SQL Editor, run this line with your email:
   ```sql
   insert into public.admins (user_id) select id from auth.users where email = 'you@example.com';
   ```
5. Go to **Authentication → Sign In / Providers** and turn **off** "Allow new users to sign up", so only you can log in.
6. Go to **Project Settings → API** and copy the **Project URL** and the **anon public** key into the `CONFIG` block near the top of the `<script>` in `index.html`:
   ```js
   SUPABASE_URL: 'https://xxxx.supabase.co',
   SUPABASE_ANON_KEY: 'eyJhbGciOi...',
   ```
   The anon key is safe to put in the page. **Never** put the service role key or the Paystack secret key in `index.html`.

## 2. Paystack payment functions

Install the Supabase CLI, then run these from the folder that contains `supabase/`:

```bash
supabase login
supabase link --project-ref YOUR_PROJECT_REF
supabase secrets set PAYSTACK_SECRET_KEY=sk_test_xxx SITE_URL=https://yourdomain.com
supabase functions deploy create-order
supabase functions deploy verify-order
```

- Test with `sk_test_…` first, then switch to `sk_live_…` once your Paystack business account is approved for Ghana (GHS). MoMo and card both appear automatically on the Paystack page.
- `SITE_URL` is where customers come back to after paying. The shop then confirms the payment, marks the order **paid** and reduces stock.
- If a customer closes the page before coming back, the order stays **pending**. Open the Orders tab in admin and click **Check payment**.

## 3. Put it online

Upload `index.html` to any static host, such as Cloudflare Pages (you already use Cloudflare), Netlify or Vercel. Then connect your domain.

## 4. Using the admin page

Go to `/#admin` and sign in. From there you can:

- **Products → Add product:** set the name, brand, category, price, an optional "was" price (which shows a *Sale* badge), stock, sizes (e.g. `50ml, 100ml`) and a description.
- **Photos:** click or drag to upload several at once. They're resized automatically to save your customers' data. The first photo is the cover, and ★ makes any photo the cover.
- **Show in shop:** untick this to hide a product without deleting it.
- **Bestseller:** puts the product first and adds a badge.
- **Orders:** see customer details, items and totals, and change the status (paid, processing, shipped, delivered).
- **Settings:** store name, the announcement bar, the WhatsApp number (this adds an "Order on WhatsApp" button at checkout) and the delivery fee.

## Good to know

- Each product has one price for all its sizes. If 50ml and 100ml cost different amounts, add them as separate products.
- Orders placed through WhatsApp go to your chat, not the Orders tab.
- To change the categories list or tagline, edit `CATEGORIES` and `TAGLINE` in `CONFIG`. To change the colours, edit the variables at the top of the `<style>` block.
