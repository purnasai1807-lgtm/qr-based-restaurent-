"use client";

import React, { useState } from "react";
import { Check, Copy, Download, ExternalLink, Image as ImageIcon, Printer, UtensilsCrossed, X } from "lucide-react";
import { API_V1 } from "@/lib/config";

export function resolveLiveQrBaseUrl(serverOrigin?: string | null): string {
  if (typeof window !== "undefined") {
    const loc = window.location.origin;
    if (!loc.includes("localhost") && !loc.includes("127.0.0.1")) {
      return loc;
    }
  }
  if (serverOrigin && !serverOrigin.includes("localhost") && !serverOrigin.includes("127.0.0.1")) {
    return serverOrigin.replace(/\/$/, "");
  }
  if (typeof window !== "undefined") {
    return window.location.origin;
  }
  return serverOrigin || "http://localhost:3000";
}

interface ScannableQrModalProps {
  tableCode: string;
  tableName: string;
  floorName?: string;
  restaurantName?: string;
  token: string;
  baseUrl: string;
  onClose: () => void;
}

export function ScannableQrModal({
  tableCode,
  tableName,
  floorName,
  restaurantName,
  token,
  baseUrl,
  onClose,
}: ScannableQrModalProps) {
  const [copied, setCopied] = useState(false);
  const [downloadingPng, setDownloadingPng] = useState(false);

  const cleanBase = baseUrl.replace(/\/$/, "");
  const scanUrl = `${cleanBase}/q/${token}`;
  const svgUrl = `${API_V1}/public/qr/${token}/svg?base_url=${encodeURIComponent(cleanBase)}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(scanUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDownloadPng = async () => {
    setDownloadingPng(true);
    try {
      const res = await fetch(svgUrl);
      const svgText = await res.text();
      const svgBlob = new Blob([svgText], { type: "image/svg+xml;charset=utf-8" });
      const blobUrl = URL.createObjectURL(svgBlob);

      const img = new Image();
      img.onload = () => {
        // Render a crisp 800x1040 printable tabletop tent card PNG
        const canvas = document.createElement("canvas");
        canvas.width = 800;
        canvas.height = 1040;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, 800, 1040);

          // Top emerald accent header
          ctx.fillStyle = "#0b6b63";
          ctx.fillRect(0, 0, 800, 170);

          ctx.fillStyle = "#ffffff";
          ctx.font = "800 40px 'Plus Jakarta Sans', Inter, sans-serif";
          ctx.textAlign = "center";
          ctx.fillText((restaurantName || "DineOS Restaurant").slice(0, 28), 400, 88);

          ctx.fillStyle = "#a7f3d0";
          ctx.font = "600 22px Inter, sans-serif";
          ctx.fillText("SCAN TO VIEW MENU & ORDER", 400, 134);

          // QR image centered
          ctx.drawImage(img, 140, 220, 520, 520);

          // Table pill
          ctx.fillStyle = "#0f172a";
          ctx.font = "800 54px 'Plus Jakarta Sans', Inter, sans-serif";
          ctx.fillText(`TABLE ${tableCode}`, 400, 840);

          ctx.fillStyle = "#64748b";
          ctx.font = "500 26px Inter, sans-serif";
          ctx.fillText([tableName, floorName].filter(Boolean).join("  ·  "), 400, 892);

          ctx.fillStyle = "#94a3b8";
          ctx.font = "500 20px Inter, sans-serif";
          ctx.fillText("No app download required · Point phone camera at QR", 400, 975);

          const pngUrl = canvas.toDataURL("image/png");
          const a = document.createElement("a");
          a.href = pngUrl;
          a.download = `Table-${tableCode}-TentCard.png`;
          a.click();
        }
        URL.revokeObjectURL(blobUrl);
        setDownloadingPng(false);
      };
      img.onerror = () => {
        URL.revokeObjectURL(blobUrl);
        setDownloadingPng(false);
      };
      img.src = blobUrl;
    } catch {
      setDownloadingPng(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-up"
      onClick={onClose}
    >
      <div
        className="bg-[#faf9f6] rounded-3xl max-w-md w-full p-5 sm:p-6 space-y-4 shadow-2xl border border-stone-200 max-h-[92vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between no-print">
          <div className="text-left">
            <h3 className="font-extrabold text-lg text-slate-900">Tabletop QR Tent Card</h3>
            <p className="text-xs text-slate-500">Print-ready card or instant mobile camera scan</p>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:bg-stone-200/70 hover:text-slate-800"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Luxury Tabletop Tent Card Preview */}
        <div className="print-card rounded-3xl overflow-hidden bg-white border border-stone-200 shadow-lg text-center">
          <div className="bg-gradient-to-br from-teal-700 via-teal-800 to-emerald-950 px-5 py-4 text-white">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-emerald-200">
              <UtensilsCrossed className="w-3.5 h-3.5" /> {restaurantName || "DineOS"}
            </div>
            <div className="text-xs font-semibold text-white/90 mt-1">Scan to Browse Menu &amp; Order</div>
          </div>

          <div className="p-6 space-y-3">
            <div className="p-3 rounded-2xl bg-white border-2 border-teal-700/15 inline-block shadow-xs">
              <img src={svgUrl} alt={`Scannable QR code for ${tableCode}`} className="w-52 h-52 mx-auto" />
            </div>
            <div>
              <div className="text-2xl font-black text-slate-900 tracking-tight">TABLE {tableCode}</div>
              <div className="text-xs text-slate-500 font-medium mt-0.5">
                {[tableName, floorName].filter(Boolean).join(" · ")}
              </div>
            </div>
          </div>
        </div>

        {/* Scan Link + Copy */}
        <div className="flex items-center gap-2 bg-white p-2 rounded-xl border border-stone-200 no-print">
          <div className="text-[11px] text-slate-600 truncate font-mono flex-1 pl-1.5">{scanUrl}</div>
          <button
            type="button"
            onClick={handleCopy}
            className="px-2.5 py-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-slate-800 text-[11px] font-bold inline-flex items-center gap-1 shrink-0"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>

        {cleanBase.includes("localhost") || cleanBase.includes("127.0.0.1") ? (
          <div className="text-xs text-amber-900 bg-amber-50 border border-amber-200 p-3 rounded-xl no-print">
            Heads up: &ldquo;localhost&rdquo; only opens on this computer. Set QR Base URL to your Wi-Fi IP or live HTTPS domain so real customer phones can scan it.
          </div>
        ) : (
          <div className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 p-2.5 rounded-xl text-center font-medium no-print">
            Ready for real phones — point any camera at this QR to start ordering!
          </div>
        )}

        {/* Export & Launch Actions */}
        <div className="grid grid-cols-2 gap-2 no-print">
          <button
            type="button"
            disabled={downloadingPng}
            onClick={handleDownloadPng}
            className="py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
          >
            <ImageIcon className="w-3.5 h-3.5" /> {downloadingPng ? "Exporting..." : "Download PNG Card"}
          </button>
          <a
            href={svgUrl}
            download={`QR-${tableCode}.svg`}
            className="py-2.5 rounded-xl border border-stone-300 bg-white text-slate-800 text-xs font-bold inline-flex items-center justify-center gap-1.5 hover:bg-stone-50"
          >
            <Download className="w-3.5 h-3.5" /> Download SVG
          </a>
          <button
            type="button"
            onClick={() => window.print()}
            className="py-2.5 rounded-xl border border-stone-300 bg-white text-slate-800 text-xs font-bold inline-flex items-center justify-center gap-1.5 hover:bg-stone-50"
          >
            <Printer className="w-3.5 h-3.5" /> Print Card
          </button>
          <a
            href={scanUrl}
            target="_blank"
            rel="noreferrer"
            className="py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
          >
            <ExternalLink className="w-3.5 h-3.5" /> Open Live Menu
          </a>
        </div>
      </div>
    </div>
  );
}
