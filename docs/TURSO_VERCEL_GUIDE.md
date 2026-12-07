# Permanent Multi-Device Cloud Database Setup on Vercel (Free Turso SQLite)

Your website already auto-creates all tables and auto-seeds your 10 perfumes, 5 CMS pages, and 2 Admin accounts (`prisma/cloud-seed.json`) on first visit once Turso is connected.

## 3-Minute Setup (Zero CLI Required)
1. Go to **https://turso.tech** and sign in with GitHub (100% free tier).
2. Create a database (for example `the-ghost-perfumes`) and click **Create Token** / **Generate Token** (copy both):
   - **Database URL** (`libsql://your-db-name.turso.io`)
   - **Auth Token** (`eyJ...`)
3. Open **Vercel Dashboard → Your Project (`theghostperfume`) → Settings → Environment Variables** and add:
   - `TURSO_DATABASE_URL` = `libsql://your-db-name.turso.io`
   - `TURSO_AUTH_TOKEN` = `eyJ...`
   - Also make sure `JWT_SECRET`, `ADMIN_EMAILS`, and `ADMIN_SEED_PASSWORD` are set.
4. Go to **Deployments → Redeploy**.

Once redeployed, every image upload, page edit, new perfume, user registration, cart, and live order tracking update from **any phone or laptop** will sync permanently across **all devices**!
