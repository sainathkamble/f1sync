import { Server } from "socket.io";
import { redisSubscriber } from "../db/redis.js";
import { LIVETIMING_TOPICS } from "../constants.js";
import { handleChannelMessage, replayLatestLiveTiming } from "./handlers.js";

let io;

export const initWebSocket = async (httpServer) => {
  io = new Server(httpServer, {
    cors: {
      origin: process.env.NODE_ENV === "development" 
        ? "http://localhost:5173" 
        : process.env.CLIENT_URL,   
      methods: ["GET", "POST"],
      credentials: true,
    },
    transports: ["websocket", "polling"],
  });

  // Subscribe once on startup to all livetiming Redis channels.
  if (redisSubscriber.isReady) {
    try {
      await Promise.all(
        LIVETIMING_TOPICS.map((topic) =>
          redisSubscriber.subscribe(`channel:livetiming:${topic}`, (message) => {
            handleChannelMessage(io, `channel:livetiming:${topic}`, message);
          })
        )
      );
      console.log(`[WS] Subscribed to livetiming channels (${LIVETIMING_TOPICS.length} topics)`);
    } catch (err) {
      console.error("[WS] Failed to subscribe to livetiming channels:", err.message);
    }
  } else {
    console.warn("[WS] Redis subscriber is unavailable; livetiming events will not stream.");
  }

  io.on("connection", (socket) => {
    console.log(`[WS] Client connected: ${socket.id}`);

    // Frontend subscribes to official live timing stream
    socket.on("join:livetiming", async () => {
      const room = "livetiming";
      await socket.join(room);
      replayLatestLiveTiming(socket);
      socket.emit("joined:livetiming", { room, message: "Joined official live timing stream." });
      console.log(`[WS] ${socket.id} joined room "${room}"`);
    });

    socket.on("leave:livetiming", async () => {
      const room = "livetiming";
      await socket.leave(room);
      console.log(`[WS] ${socket.id} left room "${room}"`);
    });

    socket.on("disconnect", async (reason) => {
      console.log(`[WS] Client disconnected: ${socket.id} (${reason})`);
    });

    socket.on("ping", () => {
      socket.emit("pong", { timestamp: new Date().toISOString() });
    });
  });

  console.log("✅ WebSocket server initialised");
  return io;
};

export { io };