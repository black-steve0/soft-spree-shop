# Shop (EN / AR) — Local SQLite + Stripe

A self-hosted bilingual shop. Soft pastel UI, RTL when Arabic is active.

## Features
- English + Arabic with auto-detection and a manual toggle (layout flips to RTL for Arabic).
- Customer storefront: category filter, product detail, cart, Stripe Checkout.
- Admin panel: add / edit / delete products, manage stock, manage categories.
- Local SQLite database (file at `data/shop.db`) — no external DB needed.
- User accounts (email + password) with sessions.
- Product image uploads (stored under `uploads/`).

## Setup

```bash
cd shop-app
npm install
cp .env.example .env
#   edit .env: set SESSION_SECRET, Stripe keys, ADMIN_EMAIL/ADMIN_PASSWORD
npm run seed     # creates the DB, default categories, and the admin user
npm run dev      # http://localhost:3000
```

Visit `/admin` and sign in with the credentials from `.env` to manage the catalog.

## Stripe
Use **test mode** keys (`sk_test_…`) while developing. Test card: `4242 4242 4242 4242`, any future expiry, any CVC.

## Data
Everything lives in `./data/shop.db` (SQLite) and `./uploads/` (product images). Back up those two paths to back up your store.
