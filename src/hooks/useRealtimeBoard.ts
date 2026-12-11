import { useEffect, useRef, useState } from "react";
import type { PresenceMember, RealtimeBoardEvent } from "../shared/types";
import { api } from "../lib/api";

interface UseRealtimeBoardOptions {
  boardId: string | null;
  onEvent: (event: RealtimeBoardEvent) => void;
  onReconnectSync: () => void;
}

export function useRealtimeBoard({
  boardId,
  onEvent,
  onReconnectSync,
}: UseRealtimeBoardOptions) {
  const [presenceMembers, setPresenceMembers] = useState<PresenceMember[]>([]);
  const [connectionState, setConnectionState] = useState<
    "connecting" | "connected" | "reconnecting" | "offline"
  >("offline");

  const onEventRef = useRef(onEvent);
  const onReconnectRef = useRef(onReconnectSync);
  onEventRef.current = onEvent;
  onReconnectRef.current = onReconnectSync;

  useEffect(() => {
    if (!boardId) {
      setPresenceMembers([]);
      setConnectionState("offline");
      return;
    }

    let cancelled = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let attempts = 0;
    let hasConnectedOnce = false;

    async function connect() {
      if (cancelled || !boardId) return;
      setConnectionState(hasConnectedOnce ? "reconnecting" : "connecting");

      try {
        const ticket = await api.auth.wsTicket();
        if (cancelled) return;

        const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
        const wsUrl = `${proto}//${window.location.host}/ws?boardId=${encodeURIComponent(
          boardId
        )}&ticket=${encodeURIComponent(ticket)}`;

        ws = new WebSocket(wsUrl);

        ws.onopen = () => {
          if (cancelled) return;
          const wasReconnect = hasConnectedOnce;
          hasConnectedOnce = true;
          attempts = 0;
          setConnectionState("connected");
          if (wasReconnect) {
            onReconnectRef.current();
          }
        };

        ws.onmessage = (msg) => {
          try {
            const event = JSON.parse(msg.data) as RealtimeBoardEvent;
            if (event.type === "presence:update") {
              setPresenceMembers(event.members);
              return;
            }
            onEventRef.current(event);
          } catch {
            // Ignore malformed message frames
          }
        };

        ws.onclose = () => {
          if (cancelled) return;
          setConnectionState("reconnecting");
          const delay = Math.min(1000 * Math.pow(2, attempts), 15000);
          attempts += 1;
          reconnectTimer = setTimeout(connect, delay);
        };

        ws.onerror = () => {
          ws?.close();
        };
      } catch {
        if (cancelled) return;
        setConnectionState("reconnecting");
        const delay = Math.min(1500 * Math.pow(2, attempts), 15000);
        attempts += 1;
        reconnectTimer = setTimeout(connect, delay);
      }
    }

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (ws) {
        ws.onclose = null;
        ws.close();
      }
    };
  }, [boardId]);

  return { presenceMembers, connectionState };
}
