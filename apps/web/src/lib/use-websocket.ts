"use client";

import { useEffect, useRef, useState } from "react";

export function useRealtimeSocket(
  url: string | null,
  onEvent: (event: { event: string; payload: any; timestamp?: string }) => void
) {
  const [connected, setConnected] = useState(false);
  const handlerRef = useRef(onEvent);
  handlerRef.current = onEvent;

  useEffect(() => {
    if (!url || typeof window === "undefined") return;
    let active = true;
    let socket: WebSocket | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let pingTimer: ReturnType<typeof setInterval> | null = null;
    let failedAttempts = 0;

    const connect = () => {
      if (!active) return;
      try {
        socket = new WebSocket(url);
        socket.onopen = () => {
          failedAttempts = 0;
          setConnected(true);
          pingTimer = setInterval(() => {
            if (socket?.readyState === WebSocket.OPEN) {
              socket.send("ping");
            }
          }, 25000);
        };
        socket.onmessage = (evt) => {
          try {
            const parsed = JSON.parse(evt.data);
            if (parsed.event && parsed.event !== "pong") {
              handlerRef.current(parsed);
            }
          } catch {
            // ignore non-json
          }
        };
        socket.onclose = () => {
          setConnected(false);
          if (pingTimer) clearInterval(pingTimer);
          failedAttempts += 1;
          // Back off and yield gracefully to HTTP polling fallback if WS is unavailable
          if (active && failedAttempts <= 3) {
            retryTimer = setTimeout(connect, 3000 * failedAttempts);
          }
        };
        socket.onerror = () => {
          socket?.close();
        };
      } catch {
        setConnected(false);
      }
    };

    connect();
    return () => {
      active = false;
      if (retryTimer) clearTimeout(retryTimer);
      if (pingTimer) clearInterval(pingTimer);
      socket?.close();
    };
  }, [url]);

  return { connected };
}
