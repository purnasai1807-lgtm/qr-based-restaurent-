import React from "react";
import Link from "next/link";
import { ArrowLeft, UtensilsCrossed } from "lucide-react";

export const metadata = {
  title: "Terms of Service · DineOS",
  description: "Commercial Terms of Service, Subscription Billing, and Refund Policy for DineOS.",
};

export default function TermsPage() {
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
            <p className="text-xs font-bold uppercase tracking-widest text-teal-700">Commercial SaaS Agreement</p>
            <h1 className="text-3xl font-extrabold text-slate-900 tracking-tight mt-1">Terms of Service</h1>
            <p className="text-xs text-slate-500 mt-2">Effective Date: November 2026</p>
          </div>

          <section className="space-y-2.5 text-sm leading-relaxed text-slate-700">
            <h2 className="text-lg font-extrabold text-slate-900">1. Platform Scope &amp; Account Responsibility</h2>
            <p>
              DineOS provides a multi-tenant cloud software platform for restaurant operations, including digital QR
              menus, table &amp; reservation management, kitchen display systems (KDS), waiter operations, POS billing,
              inventory tracking, and real-time analytics. Each subscribing restaurant business (&ldquo;Merchant&rdquo;)
              operates inside an isolated tenant workspace and is solely responsible for the accuracy of its menu prices,
              tax rates (including GSTIN and CGST/SGST rules), food safety disclosures, and staff role assignments.
            </p>
          </section>

          <section className="space-y-2.5 text-sm leading-relaxed text-slate-700">
            <h2 className="text-lg font-extrabold text-slate-900">2. Payments, Subscriptions &amp; Refunds</h2>
            <p>
              Restaurant subscription fees are billed according to the plan selected by the Merchant (monthly or annual
              billing cycles). Merchants may upgrade, downgrade, or cancel renewal at any time prior to the next billing
              date through their workspace or DineOS Support.
            </p>
            <p>
              <strong>Diner Meal Payments:</strong> DineOS records payment settlements confirmed by restaurant staff
              (Cash, UPI, Card, or Online) and optional gateway transactions processed directly into the Merchant&apos;s
              payment account. All diner meal refunds, order cancellations, and tax invoice adjustments are the sole
              responsibility of the Merchant operating that branch.
            </p>
            <p>
              <strong>SaaS Subscription Refunds:</strong> Unused trial periods incur zero charges. For paid subscription
              invoices, duplicate charges or verified billing errors are refunded in full within 7 business days upon
              written notice via a workspace support ticket.
            </p>
          </section>

          <section className="space-y-2.5 text-sm leading-relaxed text-slate-700">
            <h2 className="text-lg font-extrabold text-slate-900">3. Multi-Tenant Data Ownership</h2>
            <p>
              Merchants retain 100% ownership of their menu catalogs, orders, invoices, customer profiles, and inventory
              records. DineOS never sells Merchant or diner data to third-party advertisers or competing restaurants.
              Merchants may export sales ledgers (CSV) and customer records (JSON) directly from their dashboard at any
              time.
            </p>
          </section>

          <section className="space-y-2.5 text-sm leading-relaxed text-slate-700">
            <h2 className="text-lg font-extrabold text-slate-900">4. Acceptable Use &amp; Security</h2>
            <p>
              Users must not attempt to access another tenant&apos;s workspace, bypass role-based access controls,
              automate abusive traffic, or upload unlawful content. DineOS maintains immutable audit trails of
              administrative, billing, refund, and access-control events and reserves the right to suspend accounts
              engaged in fraud or abuse.
            </p>
          </section>

          <section className="space-y-2.5 text-sm leading-relaxed text-slate-700">
            <h2 className="text-lg font-extrabold text-slate-900">5. Service Availability &amp; Support</h2>
            <p>
              We target high availability for live restaurant operations. Scheduled maintenance windows and operational
              support requests are managed through the built-in Support Desk inside your DineOS Settings tab.
            </p>
          </section>

          <div className="pt-6 border-t border-stone-200 flex items-center justify-between text-xs text-slate-500">
            <span>DineOS Hospitality Operating System</span>
            <Link href="/privacy" className="font-bold text-teal-700 hover:underline">
              Read Privacy Policy →
            </Link>
          </div>
        </article>
      </main>
    </div>
  );
}
