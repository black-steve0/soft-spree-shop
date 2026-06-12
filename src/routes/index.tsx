import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Shop — Local SQLite setup" },
      { name: "description", content: "Bilingual EN/AR shop. Runs locally with Node + SQLite." },
    ],
  }),
  component: Index,
});

function Index() {
  return (
    <div className="min-h-screen bg-[#fdf8f4] text-[#3b3530] flex items-center justify-center px-6 py-16">
      <div className="max-w-2xl bg-white rounded-2xl shadow-sm border border-[#ece3d8] p-10">
        <h1 className="text-3xl font-bold text-[#4a2e23] mb-2">The Little Shop</h1>
        <p className="text-[#7a716a] mb-8">
          Bilingual (English / Arabic) storefront with local SQLite, admin panel, and Stripe checkout.
        </p>

        <div className="bg-[#faf3ec] border border-[#ece3d8] rounded-xl p-5 mb-6">
          <p className="text-sm text-[#7a716a] mb-3">
            This app runs <strong>locally on your machine</strong> — it can&apos;t execute inside this
            preview because SQLite needs a real filesystem. The full project lives in the{" "}
            <code className="bg-white px-1.5 py-0.5 rounded border border-[#ece3d8]">shop-app/</code>{" "}
            folder.
          </p>
        </div>

        <h2 className="text-lg font-semibold text-[#4a2e23] mb-3">Run it locally</h2>
        <pre className="bg-[#3b3530] text-[#fdf8f4] text-sm rounded-xl p-5 overflow-x-auto">
{`cd shop-app
npm install
cp .env.example .env       # then edit: Stripe keys, admin email/password
npm run seed               # creates the DB + admin user + demo products
npm run dev                # → http://localhost:3000`}
        </pre>

        <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
          <Feature title="Storefront" body="EN/AR with RTL flip, category filters, product detail, cart." />
          <Feature title="Admin panel" body="/admin — add, edit, delete products & categories; manage stock." />
          <Feature title="Auth" body="Email + password accounts via sessions stored in SQLite." />
          <Feature title="Checkout" body="Stripe Checkout (test mode supported with sk_test_… keys)." />
        </div>

        <p className="text-xs text-[#7a716a] mt-8">
          Default admin login comes from <code>ADMIN_EMAIL</code> / <code>ADMIN_PASSWORD</code> in{" "}
          <code>.env</code>. Database file: <code>shop-app/data/shop.db</code>.
        </p>
      </div>
    </div>
  );
}

function Feature({ title, body }: { title: string; body: string }) {
  return (
    <div className="bg-[#faf3ec] border border-[#ece3d8] rounded-xl p-4">
      <div className="font-semibold text-[#4a2e23] mb-1">{title}</div>
      <div className="text-[#7a716a]">{body}</div>
    </div>
  );
}
