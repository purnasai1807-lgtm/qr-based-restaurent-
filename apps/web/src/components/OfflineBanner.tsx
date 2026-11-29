"use client";

import React, { useEffect, useState } from "react";
import { flushOfflineQueue, getQueuedOperations } from "@dineos/api-client";
import { WifiOff, RefreshCw, AlertTriangle } from "lucide-react";
import { API_V1 } from "@/lib/config";
import { t } from "@/lib/i18n";

export function OfflineBanner() {
  const [online, setOnline] = useState(true);
  const [queuedCount, setQueuedCount] = useState(0);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  const refreshQueue = () => setQueuedCount(getQueuedOperations().length);

  const handleSync = async () => {
    if (!navigator.onLine) return;
    setSyncing(true);
    try {
      const res = await flushOfflineQueue(API_V1);
      refreshQueue();
      if (res.conflicts.length > 0) {
        setSyncMsg(`Synced ${res.synced} item(s). ${res.conflicts.length} conflict(s) require manual review.`);
      } else if (res.synced > 0) {
        setSyncMsg(`Synced ${res.synced} queued action(s) successfully.`);
        setTimeout(() => setSyncMsg(null), 5000);
      }
    } finally {
      setSyncing(false);
    }
  };

  useEffect(() => {
    setOnline(typeof navigator !== "undefined" ? navigator.onLine : true);
    refreshQueue();
    const onOnline = () => {
      setOnline(true);
      handleSync();
    };
    const onOffline = () => {
      setOnline(false);
      refreshQueue();
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  if (online && queuedCount === 0 && !syncMsg) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`w-full px-4 py-2.5 text-sm flex flex-wrap items-center justify-between gap-2 ${
        !online
          ? "bg-amber-600 text-white"
          : syncMsg?.includes("conflict")
          ? "bg-rose-600 text-white"
          : "bg-teal-700 text-white"
      }`}
    >
      <div className="flex items-center gap-2">
        {!online ? <WifiOff className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
        <span>
          {!online
            ? `${t("offline_notice")} (${queuedCount} pending)`
            : syncMsg || `${queuedCount} action(s) pending server confirmation.`}
        </span>
      </div>
      {online && queuedCount > 0 && (
        <button
          onClick={handleSync}
          disabled={syncing}
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-white/20 hover:bg-white/30 font-medium text-xs transition"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${syncing ? "animate-spin" : ""}`} />
          {t("sync_now")}
        </button>
      )}
    </div>
  );
}
