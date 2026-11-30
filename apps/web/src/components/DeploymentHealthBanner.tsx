"use client";

import React, { useEffect, useState } from "react";
import { Database, X } from "lucide-react";

export function DeploymentHealthBanner() {
  const [ephemeralDb, setEphemeralDb] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    let active = true;
    const check = async () => {
      try {
        const res = await fetch("/api/status");
        if (!res.ok) return;
        const data = await res.json();
        if (active && data?.api && data.api.persistent_database === false) {
          setEphemeralDb(true);
        }
      } catch {
        // ignore network hiccups on optional banner
      }
    };
    check();
    return () => {
      active = false;
    };
  }, []);

  if (!ephemeralDb || dismissed) return null;

  return (
    <div
      role="alert"
      className="w-full bg-amber-50 border-b border-amber-300 text-amber-950 px-4 py-2.5 text-xs flex items-center justify-between gap-3 no-print"
    >
      <div className="max-w-7xl mx-auto flex items-center gap-2.5 flex-1">
        <Database className="w-4 h-4 text-amber-700 shrink-0" />
        <p className="leading-snug">
          <strong>Cloud Database Required:</strong> This Vercel deployment has no PostgreSQL database connected yet, so
          temporary <code>/tmp</code> storage resets between serverless requests (causing accounts to disappear).
          Connect a free <strong>Neon Postgres</strong> database in{" "}
          <strong>Vercel Project → Storage → Create Database</strong> and redeploy for permanent real-user data.
        </p>
      </div>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        className="p-1 rounded-lg text-amber-700 hover:bg-amber-200/60 shrink-0"
        aria-label="Dismiss database notice"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}
