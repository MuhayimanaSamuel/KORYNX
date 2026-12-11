import { useEffect, useRef, useState } from "react";
import Pusher from "pusher-js";
import type { PresenceMember, RealtimeBoardEvent } from "../shared/types";
import { api, getAuthToken } from "../lib/api";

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
    let pusherClient: Pusher | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let attempts = 0;
    let hasConnectedOnce = false;

    const pusherKey = import.meta.env.VITE_PUSHER_KEY as string | undefined;
    const pusherCluster = import.meta.env.VITE_PUSHER_CLUSTER as string | undefined;

    if (pusherKey && pusherCluster) {
      const token = getAuthToken();
      pusherClient = new Pusher(pusherKey, {
        cluster: pusherCluster,
        channelAuthorization: {
          endpoint: "/api/pusher/auth",
          transport: "ajax",
          headers: {
            "X-Requested-With": "Korynx",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
        },
      });
      const channel = pusherClient.subscribe(`private-board-${boardId}`);
      const eventTypes: RealtimeBoardEvent["type"][] = [
        "task:created",
        "task:updated",
        "task:moved",
        "task:deleted",
        "column:created",
        "column:updated",
        "column:deleted",
      ];
      for (const evt of eventTypes) {
        channel.bind(evt, (payload: RealtimeBoardEvent) => {
          onEventRef.current(payload);
        });
      }
    }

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
            // Ignore malformed frames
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
      if (pusherClient) {
        pusherClient.unsubscribe(`private-board-${boardId}`);
        pusherClient.disconnect();
      }
    };
  }, [boardId]);

  return { presenceMembers, connectionState };
}
