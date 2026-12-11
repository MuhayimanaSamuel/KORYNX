import type { Server as HttpServer, IncomingMessage } from "http";
import type { Duplex } from "stream";
import Pusher from "pusher";
import { WebSocketServer, WebSocket } from "ws";
import type { PresenceMember, RealtimeBoardEvent, Role } from "../shared/types.ts";
import { consumeWsTicket, parseCookies, verifySessionToken } from "./auth.ts";
import { store } from "./store.ts";

const PRESENCE_COLORS = [
  "#2563eb",
  "#0d9488",
  "#d97706",
  "#7c3aed",
  "#db2777",
  "#059669",
  "#dc2626",
  "#4f46e5",
];

function colorForUser(userId: string): string {
  let hash = 0;
  for (let i = 0; i < userId.length; i++) {
    hash = (hash * 31 + userId.charCodeAt(i)) >>> 0;
  }
  return PRESENCE_COLORS[hash % PRESENCE_COLORS.length];
}

interface RoomClient {
  ws: WebSocket;
  presence: PresenceMember;
}

const boardRooms = new Map<string, Set<RoomClient>>();

let pusherInstance: Pusher | null | undefined;

export function getPusherServer(): Pusher | null {
  if (pusherInstance !== undefined) return pusherInstance;
  const appId = process.env.PUSHER_APP_ID;
  const key = process.env.PUSHER_KEY;
  const secret = process.env.PUSHER_SECRET;
  const cluster = process.env.PUSHER_CLUSTER;

  if (appId && key && secret && cluster) {
    pusherInstance = new Pusher({
      appId,
      key,
      secret,
      cluster,
      useTLS: true,
    });
  } else {
    pusherInstance = null;
  }
  return pusherInstance;
}

export function getBoardPresence(boardId: string): PresenceMember[] {
  const clients = boardRooms.get(boardId);
  if (!clients) return [];
  const dedup = new Map<string, PresenceMember>();
  for (const c of clients) {
    if (!dedup.has(c.presence.userId)) {
      dedup.set(c.presence.userId, c.presence);
    }
  }
  return Array.from(dedup.values());
}

function sendWsJson(ws: WebSocket, data: unknown) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(data));
  }
}

function broadcastPresence(boardId: string) {
  const clients = boardRooms.get(boardId);
  if (!clients) return;
  const payload: RealtimeBoardEvent = {
    type: "presence:update",
    boardId,
    members: getBoardPresence(boardId),
  };
  for (const client of clients) {
    sendWsJson(client.ws, payload);
  }
}

export async function broadcastBoardEvent(
  boardId: string,
  event: RealtimeBoardEvent
): Promise<void> {
  const clients = boardRooms.get(boardId);
  if (clients) {
    for (const client of clients) {
      sendWsJson(client.ws, event);
    }
  }

  const pusher = getPusherServer();
  if (pusher) {
    try {
      await pusher.trigger(`private-board-${boardId}`, event.type, event);
    } catch (err) {
      console.error("[PUSHER_TRIGGER_ERROR]", err);
    }
  }
}

export function attachRealtimeWebSocket(server: HttpServer): void {
  const wss = new WebSocketServer({ noServer: true });

  server.on("upgrade", async (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const rawUrl = req.url || "";
    if (!rawUrl.startsWith("/ws")) {
      return;
    }

    try {
      const url = new URL(rawUrl, "http://localhost");
      const boardId = url.searchParams.get("boardId");
      const ticket = url.searchParams.get("ticket");

      if (!boardId) {
        socket.write("HTTP/1.1 400 Bad Request\r\n\r\n");
        socket.destroy();
        return;
      }

      let userId = consumeWsTicket(ticket);
      if (!userId) {
        const cookies = parseCookies(req.headers.cookie);
        userId = verifySessionToken(cookies.korynx_session);
      }

      if (!userId) {
        socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
        socket.destroy();
        return;
      }

      const [user, board] = await Promise.all([
        store.findUserById(userId),
        store.findBoardById(boardId),
      ]);

      if (!user || !board) {
        socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
        socket.destroy();
        return;
      }

      const member = await store.findMember(user.id, board.workspaceId);
      if (!member) {
        socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
        socket.destroy();
        return;
      }

      wss.handleUpgrade(req, socket, head, (ws) => {
        const client: RoomClient = {
          ws,
          presence: {
            userId: user.id,
            name: user.name,
            email: user.email,
            role: member.role as Role,
            color: colorForUser(user.id),
            connectedAt: new Date().toISOString(),
          },
        };

        let room = boardRooms.get(boardId);
        if (!room) {
          room = new Set<RoomClient>();
          boardRooms.set(boardId, room);
        }
        room.add(client);

        broadcastPresence(boardId);

        const heartbeat = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.ping();
          }
        }, 25000);

        ws.on("close", () => {
          clearInterval(heartbeat);
          const currentRoom = boardRooms.get(boardId);
          if (currentRoom) {
            currentRoom.delete(client);
            if (currentRoom.size === 0) {
              boardRooms.delete(boardId);
            } else {
              broadcastPresence(boardId);
            }
          }
        });

        ws.on("error", () => {
          clearInterval(heartbeat);
        });
      });
    } catch (err) {
      console.error("[WS_UPGRADE_ERROR]", err);
      socket.destroy();
    }
  });
}
