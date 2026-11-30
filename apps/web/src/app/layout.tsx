import type { Metadata } from "next";
import "./globals.css";
import { AuthProvider } from "@/lib/auth-context";
import { OfflineBanner } from "@/components/OfflineBanner";
import { DeploymentHealthBanner } from "@/components/DeploymentHealthBanner";

export const metadata: Metadata = {
  title: "DineOS — Commercial QR Restaurant Operations SaaS",
  description:
    "Multi-tenant QR table ordering, Kitchen Display System, Waiter & Floor Operations, GST-ready POS, Inventory, and Real Analytics.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@500;600;700&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-screen bg-[#faf9f6] text-slate-900">
        <AuthProvider>
          <OfflineBanner />
          <DeploymentHealthBanner />
          {children}
        </AuthProvider>
      </body>
    </html>
  );
}
