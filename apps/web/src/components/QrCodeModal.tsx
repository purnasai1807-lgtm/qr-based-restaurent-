"use client";

import React from "react";
import { Download, ExternalLink } from "lucide-react";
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
  token: string;
  baseUrl: string;
  onClose: () => void;
}

export function ScannableQrModal({
  tableCode,
  tableName,
  floorName,
  token,
  baseUrl,
  onClose,
}: ScannableQrModalProps) {
  const cleanBase = baseUrl.replace(/\/$/, "");
  const scanUrl = `${cleanBase}/q/${token}`;
  const svgUrl = `${API_V1}/public/qr/${token}/svg?base_url=${encodeURIComponent(cleanBase)}`;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="bg-white rounded-3xl max-w-sm w-full p-6 text-center space-y-4 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="text-left">
            <h3 className="font-bold text-lg text-slate-900">
              {tableCode} · {tableName}
            </h3>
            {floorName && <p className="text-xs text-slate-500">{floorName}</p>}
          </div>
          <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-900">
            Close
          </button>
        </div>

        <div className="p-4 rounded-2xl bg-white border-2 border-slate-200 inline-block mx-auto">
          <img
            src={svgUrl}
            alt={`Scannable QR code for ${tableCode}`}
            className="w-56 h-56 mx-auto"
          />
        </div>

        <div className="text-xs text-slate-600 break-all bg-slate-50 p-2.5 rounded-xl border border-slate-200 font-mono">
          {scanUrl}
        </div>

        {cleanBase.includes("localhost") || cleanBase.includes("127.0.0.1") ? (
          <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 p-2.5 rounded-xl">
            Heads up: &ldquo;localhost&rdquo; only opens on this computer. Set the QR Base URL to your Wi-Fi IP or live domain so real phones can scan it.
          </div>
        ) : (
          <div className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 p-2 rounded-xl">
            Point any phone camera at this QR code to open the live dining menu!
          </div>
        )}

        <div className="grid grid-cols-2 gap-2">
          <a
            href={svgUrl}
            download={`QR-${tableCode}.svg`}
            className="py-2.5 rounded-xl border border-slate-300 text-slate-800 text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5" /> Download SVG
          </a>
          <a
            href={scanUrl}
            target="_blank"
            rel="noreferrer"
            className="py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
          >
            <ExternalLink className="w-3.5 h-3.5" /> Open Link
          </a>
        </div>
      </div>
    </div>
  );
}
