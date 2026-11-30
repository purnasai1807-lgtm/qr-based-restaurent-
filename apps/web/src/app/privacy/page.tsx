import React from "react";
import Link from "next/link";
import { ArrowLeft, ShieldCheck, UtensilsCrossed } from "lucide-react";

export const metadata = {
  title: "Privacy Policy · DineOS",
  description: "Data protection, consent-first diner privacy, DPDP Act & GDPR compliance for DineOS.",
};

export default function PrivacyPage() {
  return (
    <div className="min-h-screen bg-[#faf9f6] text-slate-800">
      <header className="border-b border-stone-200 bg-white sticky top-0 z-20">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2 font-extrabold text-slate-900">
            <div className="w-8 h-8 rounded-xl bg-teal-700 text-white flex items-center justify-center">
              <UtensilsCrossed className="w-4 h-4" />
            </div>
            DineOS
          </Link>
          <Link href="/" className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-teal-700">
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Home
          </Link>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-12">
        <article className="bg-white rounded-3xl border border-stone-200 p-8 sm:p-12 shadow-xs space-y-8">
          <div className="border-b border-stone-200 pb-6">
            <p className="text-xs font-bold uppercase tracking-widest text-teal-700 inline-flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5" /> Consent-First Data Protection
            </p>
            <h1 className="text-3xl font-extrabold text-slate-900 tracking-tight mt-1">Privacy Policy</h1>
            <p className="text-xs text-slate-500 mt-2">Effective Date: November 2026</p>
          </div>

          <section className="space-y-2.5 text-sm leading-relaxed text-slate-700">
            <h2 className="text-lg font-extrabold text-slate-900">1. Information We Collect</h2>
            <ul className="list-disc pl-5 space-y-1.5">
              <li>
                <strong>Restaurant Staff &amp; Owners:</strong> Full name, business email, phone number, role &amp;
                branch assignments, hashed passwords, and security audit timestamps.
              </li>
              <li>
                <strong>Dine-In Guests (QR Ordering):</strong> Guests can browse menus and place table orders without
                creating an account. We store an opaque table session token in the guest&apos;s browser strictly to link
                their orders, service calls, and post-payment digital receipt to their table.
              </li>
              <li>
                <strong>Reservations &amp; Consented CRM Profiles:</strong> Name, phone number, optional email, party
                size, loyalty balance, and dining feedback submitted explicitly with guest consent.
              </li>
            </ul>
          </section>

          <section className="space-y-2.5 text-sm leading-relaxed text-slate-700">
            <h2 className="text-lg font-extrabold text-slate-900">2. How Data Is Isolated &amp; Protected</h2>
            <p>
              All restaurant data is stored in encrypted PostgreSQL infrastructure with strict server-side multi-tenant
              filtering so one restaurant can never access another restaurant&apos;s records. Passwords are salted and
              hashed using PBKDF2-SHA256, reset/invitation tokens are stored exclusively as SHA-256 hashes, and staff
              deactivation or password resets immediately revoke active JWT sessions.
            </p>
          </section>

          <section className="space-y-2.5 text-sm leading-relaxed text-slate-700">
            <h2 className="text-lg font-extrabold text-slate-900">3. Guest Data Rights (India DPDP Act &amp; GDPR)</h2>
            <p>
              Diners have the right to request a complete portable export of their profile, order, reservation, and
              loyalty history, or to request permanent anonymization of personally identifiable information (PII).
              Authorized restaurant administrators can execute both data export and irreversible anonymization directly
              from the DineOS Customers &amp; Privacy dashboard while preserving anonymized statutory tax/invoice totals.
            </p>
          </section>

          <section className="space-y-2.5 text-sm leading-relaxed text-slate-700">
            <h2 className="text-lg font-extrabold text-slate-900">4. Subprocessors &amp; Infrastructure</h2>
            <p>
              DineOS relies on enterprise cloud subprocessors solely to deliver the platform: Vercel (application
              hosting and CDN media storage), Neon (managed PostgreSQL database), and optional email/payment providers
              configured by the platform operator or Merchant.
            </p>
          </section>

          <div className="pt-6 border-t border-stone-200 flex items-center justify-between text-xs text-slate-500">
            <span>DineOS Hospitality Operating System</span>
            <Link href="/terms" className="font-bold text-teal-700 hover:underline">
              Read Terms of Service →
            </Link>
          </div>
        </article>
      </main>
    </div>
  );
}
