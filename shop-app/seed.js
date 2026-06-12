require('dotenv').config();
const bcrypt = require('bcryptjs');
const db = require('./db');

const adminEmail = process.env.ADMIN_EMAIL || 'admin@example.com';
const adminPassword = process.env.ADMIN_PASSWORD || 'changeme123';

// Default categories
const cats = [
  { slug: 'home', name_en: 'Home Goods', name_ar: 'مستلزمات المنزل' },
  { slug: 'beauty', name_en: 'Beauty', name_ar: 'الجمال' },
  { slug: 'food', name_en: 'Food', name_ar: 'طعام' },
];
const insertCat = db.prepare(
  'INSERT OR IGNORE INTO categories (slug, name_en, name_ar) VALUES (?, ?, ?)'
);
cats.forEach((c) => insertCat.run(c.slug, c.name_en, c.name_ar));

// Sample products (only if table empty)
const count = db.prepare('SELECT COUNT(*) AS n FROM products').get().n;
if (count === 0) {
  const homeId = db.prepare('SELECT id FROM categories WHERE slug=?').get('home').id;
  const beautyId = db.prepare('SELECT id FROM categories WHERE slug=?').get('beauty').id;
  const insP = db.prepare(`INSERT INTO products
    (category_id, name_en, name_ar, description_en, description_ar, price_cents, stock)
    VALUES (?, ?, ?, ?, ?, ?, ?)`);
  insP.run(homeId, 'Ceramic Mug', 'كوب سيراميك', 'Hand-glazed ceramic mug.', 'كوب سيراميك مصقول يدوياً.', 1500, 25);
  insP.run(homeId, 'Linen Throw', 'غطاء كتاني', 'Soft linen throw blanket.', 'غطاء كتاني ناعم.', 4500, 10);
  insP.run(beautyId, 'Rose Soap', 'صابون الورد', 'Handmade rose soap bar.', 'صابون الورد المصنوع يدوياً.', 800, 50);
}

// Admin user
const existing = db.prepare('SELECT id FROM users WHERE email=?').get(adminEmail);
if (existing) {
  console.log(`Admin user already exists: ${adminEmail}`);
} else {
  const hash = bcrypt.hashSync(adminPassword, 10);
  db.prepare('INSERT INTO users (email, password_hash, name, is_admin, email_verified) VALUES (?, ?, ?, 1, 1)')
    .run(adminEmail, hash, 'Admin');
  console.log(`Created admin user: ${adminEmail} / ${adminPassword}`);
}

console.log('Seed complete.');
