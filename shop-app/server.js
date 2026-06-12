require('dotenv').config();
const path = require('path');
const fs = require('fs');
const express = require('express');
const session = require('express-session');
const SQLiteStore = require('connect-sqlite3')(session);
const bcrypt = require('bcryptjs');
const multer = require('multer');
const expressLayouts = require('express-ejs-layouts');
const crypto = require('crypto');
const db = require('./db');
const { sendVerificationEmail } = require('./mailer');

const app = express();
const PORT = process.env.PORT || 3000;

// --- Locales ---------------------------------------------------------------
const locales = {
  en: require('./locales/en.json'),
  ar: require('./locales/ar.json'),
};
function detectLang(req) {
  if (req.query.lang && locales[req.query.lang]) return req.query.lang;
  if (req.session && req.session.lang) return req.session.lang;
  const al = (req.headers['accept-language'] || '').toLowerCase();
  if (al.startsWith('ar')) return 'ar';
  return 'en';
}
function tFor(lang) {
  return (key, vars = {}) => {
    let s = locales[lang][key] ?? locales.en[key] ?? key;
    Object.entries(vars).forEach(([k, v]) => { s = s.replace(`{${k}}`, v); });
    return s;
  };
}

// --- Uploads ---------------------------------------------------------------
const UPLOAD_DIR = path.join(__dirname, 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });
const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase().replace(/[^.\w]/g, '');
      cb(null, `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`);
    },
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
});

// --- View engine -----------------------------------------------------------
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(expressLayouts);
app.set('layout', 'layout');

// --- Middleware ------------------------------------------------------------
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use('/static', express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(UPLOAD_DIR));

app.use(session({
  store: new SQLiteStore({ db: 'sessions.sqlite', dir: path.join(__dirname, 'data') }),
  secret: process.env.SESSION_SECRET || 'dev-secret-change-me',
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', maxAge: 1000 * 60 * 60 * 24 * 30 },
}));

// Make common variables available to all views
app.use((req, res, next) => {
  const lang = detectLang(req);
  req.lang = lang;
  req.t = tFor(lang);
  const user = req.session.userId
    ? db.prepare('SELECT id, email, name, is_admin FROM users WHERE id=?').get(req.session.userId)
    : null;
  req.user = user;
  const cart = req.session.cart || {};
  const cartCount = Object.values(cart).reduce((s, q) => s + q, 0);

  res.locals.lang = lang;
  res.locals.dir = lang === 'ar' ? 'rtl' : 'ltr';
  res.locals.t = req.t;
  res.locals.user = user;
  res.locals.cartCount = cartCount;
  res.locals.currentPath = req.path;
  res.locals.nameField = lang === 'ar' ? 'name_ar' : 'name_en';
  res.locals.descField = lang === 'ar' ? 'description_ar' : 'description_en';
  res.locals.formatPrice = (cents) => {
    const cur = (process.env.STRIPE_CURRENCY || 'usd').toUpperCase();
    return `${(cents / 100).toFixed(2)} ${cur}`;
  };
  next();
});

function requireAuth(req, res, next) {
  if (!req.user) return res.redirect('/login');
  next();
}
function requireAdmin(req, res, next) {
  if (!req.user || !req.user.is_admin) return res.status(403).send('Forbidden');
  next();
}

// --- Language switch -------------------------------------------------------
app.get('/lang/:lang', (req, res) => {
  if (locales[req.params.lang]) req.session.lang = req.params.lang;
  res.redirect(req.get('referer') || '/');
});

// --- Shop ------------------------------------------------------------------
app.get('/', (req, res) => {
  const cats = db.prepare('SELECT * FROM categories ORDER BY name_en').all();
  const categoryId = req.query.category ? parseInt(req.query.category, 10) : null;
  let products;
  if (categoryId) {
    products = db.prepare('SELECT * FROM products WHERE active=1 AND category_id=? ORDER BY created_at DESC').all(categoryId);
  } else {
    products = db.prepare('SELECT * FROM products WHERE active=1 ORDER BY created_at DESC').all();
  }
  res.render('shop/index', { title: res.locals.t('site_name'), cats, products, categoryId });
});

app.get('/product/:id', (req, res) => {
  const p = db.prepare('SELECT * FROM products WHERE id=? AND active=1').get(req.params.id);
  if (!p) return res.status(404).send('Not found');
  res.render('shop/product', { title: p[res.locals.nameField], product: p });
});

// --- Cart ------------------------------------------------------------------
app.post('/cart/add', (req, res) => {
  const id = parseInt(req.body.product_id, 10);
  const qty = Math.max(1, parseInt(req.body.quantity || '1', 10));
  const p = db.prepare('SELECT id, stock FROM products WHERE id=? AND active=1').get(id);
  if (!p) return res.redirect('/');
  req.session.cart = req.session.cart || {};
  const next = (req.session.cart[id] || 0) + qty;
  req.session.cart[id] = Math.min(next, p.stock);
  res.redirect('/cart');
});

app.post('/cart/update', (req, res) => {
  const id = parseInt(req.body.product_id, 10);
  const qty = parseInt(req.body.quantity, 10);
  req.session.cart = req.session.cart || {};
  if (!qty || qty <= 0) {
    delete req.session.cart[id];
  } else {
    const p = db.prepare('SELECT stock FROM products WHERE id=?').get(id);
    req.session.cart[id] = Math.min(qty, p ? p.stock : qty);
  }
  res.redirect('/cart');
});

app.post('/cart/remove', (req, res) => {
  const id = parseInt(req.body.product_id, 10);
  if (req.session.cart) delete req.session.cart[id];
  res.redirect('/cart');
});

function cartItems(cart) {
  const ids = Object.keys(cart || {}).map((x) => parseInt(x, 10)).filter(Boolean);
  if (ids.length === 0) return [];
  const placeholders = ids.map(() => '?').join(',');
  const rows = db.prepare(`SELECT * FROM products WHERE id IN (${placeholders})`).all(...ids);
  return rows.map((p) => ({ product: p, quantity: cart[p.id] }));
}

app.get('/cart', (req, res) => {
  const items = cartItems(req.session.cart);
  const total = items.reduce((s, it) => s + it.product.price_cents * it.quantity, 0);
  res.render('shop/cart', { title: res.locals.t('nav_cart'), items, total });
});

// --- Checkout (Stripe) -----------------------------------------------------
app.post('/checkout', async (req, res) => {
  const items = cartItems(req.session.cart);
  if (items.length === 0) return res.redirect('/cart');
  if (!process.env.STRIPE_SECRET_KEY || process.env.STRIPE_SECRET_KEY.startsWith('sk_test_xxx')) {
    return res.status(500).send('Stripe is not configured. Set STRIPE_SECRET_KEY in .env');
  }
  const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
  const currency = (process.env.STRIPE_CURRENCY || 'usd').toLowerCase();
  const line_items = items.map((it) => ({
    quantity: it.quantity,
    price_data: {
      currency,
      unit_amount: it.product.price_cents,
      product_data: { name: it.product[res.locals.nameField] },
    },
  }));
  const base = process.env.BASE_URL || `http://localhost:${PORT}`;
  const sess = await stripe.checkout.sessions.create({
    mode: 'payment',
    line_items,
    customer_email: req.user ? req.user.email : undefined,
    success_url: `${base}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${base}/cart`,
  });
  // Record pending order
  const total = items.reduce((s, it) => s + it.product.price_cents * it.quantity, 0);
  const info = db.prepare(`INSERT INTO orders (user_id, email, total_cents, currency, status, stripe_session_id)
    VALUES (?, ?, ?, ?, 'pending', ?)`).run(
    req.user ? req.user.id : null,
    req.user ? req.user.email : null,
    total,
    currency,
    sess.id
  );
  const insertItem = db.prepare(`INSERT INTO order_items (order_id, product_id, name_snapshot, unit_price_cents, quantity)
    VALUES (?, ?, ?, ?, ?)`);
  items.forEach((it) =>
    insertItem.run(info.lastInsertRowid, it.product.id, it.product.name_en, it.product.price_cents, it.quantity)
  );
  res.redirect(303, sess.url);
});

app.get('/checkout/success', async (req, res) => {
  const sid = req.query.session_id;
  if (sid) {
    const order = db.prepare('SELECT * FROM orders WHERE stripe_session_id=?').get(sid);
    if (order && order.status === 'pending') {
      db.prepare("UPDATE orders SET status='paid' WHERE id=?").run(order.id);
      // Decrement stock
      const items = db.prepare('SELECT * FROM order_items WHERE order_id=?').all(order.id);
      const dec = db.prepare('UPDATE products SET stock = MAX(0, stock - ?) WHERE id=?');
      items.forEach((it) => it.product_id && dec.run(it.quantity, it.product_id));
    }
  }
  req.session.cart = {};
  res.render('shop/success', { title: res.locals.t('order_success_title') });
});

// --- Auth ------------------------------------------------------------------
app.get('/login', (req, res) => {
  res.render('auth/login', { title: res.locals.t('sign_in'), error: null, notice: req.query.notice || null });
});
app.post('/login', (req, res) => {
  const { email, password } = req.body;
  const user = db.prepare('SELECT * FROM users WHERE email=?').get(String(email || '').trim().toLowerCase());
  if (!user || !bcrypt.compareSync(String(password || ''), user.password_hash)) {
    return res.status(401).render('auth/login', { title: res.locals.t('sign_in'), error: res.locals.t('login_failed'), notice: null });
  }
  if (!user.email_verified) {
    return res.status(403).render('auth/verify_notice', {
      title: res.locals.t('verify_title'), email: user.email, resent: false,
    });
  }
  req.session.userId = user.id;
  res.redirect(user.is_admin ? '/admin' : '/');
});
app.get('/register', (req, res) => {
  res.render('auth/register', { title: res.locals.t('sign_up'), error: null });
});
app.post('/register', async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const name = String(req.body.name || '').trim();
  const password = String(req.body.password || '');
  if (!email || password.length < 6) {
    return res.status(400).render('auth/register', { title: res.locals.t('sign_up'), error: 'Email + password (min 6 chars) required.' });
  }
  const exists = db.prepare('SELECT id FROM users WHERE email=?').get(email);
  if (exists) {
    return res.status(400).render('auth/register', { title: res.locals.t('sign_up'), error: 'Email already registered.' });
  }
  const hash = bcrypt.hashSync(password, 10);
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare(`INSERT INTO users (email, password_hash, name, email_verified, verify_token, verify_sent_at)
              VALUES (?, ?, ?, 0, ?, datetime('now'))`).run(email, hash, name, token);
  const base = process.env.BASE_URL || `http://localhost:${PORT}`;
  try {
    await sendVerificationEmail({ to: email, link: `${base}/verify/${token}`, lang: req.lang });
  } catch (e) {
    console.error('Email send failed:', e.message);
  }
  res.render('auth/verify_notice', { title: res.locals.t('verify_title'), email, resent: false });
});

app.get('/verify/:token', (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE verify_token=?').get(req.params.token);
  if (!user) return res.status(400).render('auth/verify_result', { title: res.locals.t('verify_title'), ok: false });
  db.prepare("UPDATE users SET email_verified=1, verify_token=NULL WHERE id=?").run(user.id);
  req.session.userId = user.id;
  res.render('auth/verify_result', { title: res.locals.t('verify_title'), ok: true });
});

app.post('/verify/resend', async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const user = db.prepare('SELECT * FROM users WHERE email=?').get(email);
  if (user && !user.email_verified) {
    const token = crypto.randomBytes(32).toString('hex');
    db.prepare("UPDATE users SET verify_token=?, verify_sent_at=datetime('now') WHERE id=?").run(token, user.id);
    const base = process.env.BASE_URL || `http://localhost:${PORT}`;
    try { await sendVerificationEmail({ to: email, link: `${base}/verify/${token}`, lang: req.lang }); }
    catch (e) { console.error('Email send failed:', e.message); }
  }
  res.render('auth/verify_notice', { title: res.locals.t('verify_title'), email, resent: true });
});

app.post('/logout', (req, res) => { req.session.destroy(() => res.redirect('/')); });

// --- Admin -----------------------------------------------------------------
app.get('/admin', requireAdmin, (req, res) => {
  const productCount = db.prepare('SELECT COUNT(*) AS n FROM products').get().n;
  const categoryCount = db.prepare('SELECT COUNT(*) AS n FROM categories').get().n;
  const orderCount = db.prepare("SELECT COUNT(*) AS n FROM orders WHERE status='paid'").get().n;
  const revenue = db.prepare("SELECT COALESCE(SUM(total_cents),0) AS s FROM orders WHERE status='paid'").get().s;
  res.render('admin/dashboard', { title: res.locals.t('admin_dashboard'), productCount, categoryCount, orderCount, revenue });
});

// Products
app.get('/admin/products', requireAdmin, (req, res) => {
  const products = db.prepare(`SELECT p.*, c.name_en AS cat_name FROM products p
    LEFT JOIN categories c ON c.id = p.category_id ORDER BY p.created_at DESC`).all();
  res.render('admin/products', { title: res.locals.t('products'), products });
});
app.get('/admin/products/new', requireAdmin, (req, res) => {
  const cats = db.prepare('SELECT * FROM categories ORDER BY name_en').all();
  res.render('admin/product_form', { title: res.locals.t('new_product'), product: null, cats });
});
app.get('/admin/products/:id/edit', requireAdmin, (req, res) => {
  const product = db.prepare('SELECT * FROM products WHERE id=?').get(req.params.id);
  if (!product) return res.status(404).send('Not found');
  const cats = db.prepare('SELECT * FROM categories ORDER BY name_en').all();
  res.render('admin/product_form', { title: res.locals.t('edit'), product, cats });
});
app.post('/admin/products', requireAdmin, upload.single('image'), (req, res) => {
  const body = req.body;
  const price_cents = Math.round(parseFloat(body.price || '0') * 100);
  const stock = parseInt(body.stock || '0', 10);
  const active = body.active ? 1 : 0;
  const category_id = body.category_id ? parseInt(body.category_id, 10) : null;
  const image_path = req.file ? `/uploads/${req.file.filename}` : null;
  if (body.id) {
    const cur = db.prepare('SELECT image_path FROM products WHERE id=?').get(body.id);
    db.prepare(`UPDATE products SET category_id=?, name_en=?, name_ar=?, description_en=?, description_ar=?,
      price_cents=?, stock=?, active=?, image_path=? WHERE id=?`).run(
      category_id, body.name_en, body.name_ar, body.description_en || '', body.description_ar || '',
      price_cents, stock, active, image_path || (cur && cur.image_path) || null, body.id
    );
  } else {
    db.prepare(`INSERT INTO products (category_id, name_en, name_ar, description_en, description_ar,
      price_cents, stock, active, image_path) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      category_id, body.name_en, body.name_ar, body.description_en || '', body.description_ar || '',
      price_cents, stock, active, image_path
    );
  }
  res.redirect('/admin/products');
});
app.post('/admin/products/:id/delete', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM products WHERE id=?').run(req.params.id);
  res.redirect('/admin/products');
});

// Categories
app.get('/admin/categories', requireAdmin, (req, res) => {
  const cats = db.prepare('SELECT * FROM categories ORDER BY name_en').all();
  res.render('admin/categories', { title: res.locals.t('categories'), cats });
});
app.post('/admin/categories', requireAdmin, (req, res) => {
  const slug = String(req.body.slug || '').trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-');
  if (!slug) return res.redirect('/admin/categories');
  if (req.body.id) {
    db.prepare('UPDATE categories SET slug=?, name_en=?, name_ar=? WHERE id=?')
      .run(slug, req.body.name_en, req.body.name_ar, req.body.id);
  } else {
    db.prepare('INSERT OR IGNORE INTO categories (slug, name_en, name_ar) VALUES (?, ?, ?)')
      .run(slug, req.body.name_en, req.body.name_ar);
  }
  res.redirect('/admin/categories');
});
app.post('/admin/categories/:id/delete', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM categories WHERE id=?').run(req.params.id);
  res.redirect('/admin/categories');
});

// Orders
app.get('/admin/orders', requireAdmin, (req, res) => {
  const orders = db.prepare('SELECT * FROM orders ORDER BY created_at DESC').all();
  res.render('admin/orders', { title: res.locals.t('orders'), orders });
});

// 404
app.use((req, res) => res.status(404).send('Not found'));

app.listen(PORT, () => {
  console.log(`Shop running at http://localhost:${PORT}`);
});
