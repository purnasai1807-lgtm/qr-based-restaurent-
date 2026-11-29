import type { Metadata } from "next";
import "./globals.css";
import { AuthProvider } from "@/lib/auth-context";
import { OfflineBanner } from "@/components/OfflineBanner";

export const metadata: Metadata = {
  title: "DineOS — Effortless QR Restaurant Operations SaaS",
  description: "Multi-tenant QR-based dining, kitchen display, waiter console, POS billing, and restaurant management SaaS.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900">
        <AuthProvider>
          <OfflineBanner />
          {children}
        </AuthProvider>
      </body>
    </html>
  );
}
