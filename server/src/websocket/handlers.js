// websocket/handlers.js

const latestLiveTiming = new Map();
const LIVE_TIMING_MAX_AGE_MS = 6 * 60 * 60 * 1000;

/**
 * Called once per Redis pub/sub message.
 * Parses the raw Redis message, finds the correct io room,
 * and emits the right event to connected clients.
 *
 * @param {import("socket.io").Server} io
 * @param {string} channel  - Redis channel name e.g. "channel:positions:9158"
 * @param {string} rawMessage - Raw JSON string from Redis
 */
export const handleChannelMessage = (io, channel, rawMessage) => {
  let payload;

  try {
    payload = JSON.parse(rawMessage);
  } catch (err) {
    console.error(`[WS] Failed to parse message on channel "${channel}":`, err.message);
    return;
  }

  const { event, sessionKey, room, data, timestamp } = payload;

  if (!event || (!sessionKey && !room)) {
    console.warn(`[WS] Malformed payload on channel "${channel}":`, payload);
    return;
  }

  const resolvedRoom = room ?? `session:${sessionKey}`;
  const clientPayload = { data, timestamp, sessionKey };

  if (resolvedRoom === "livetiming" && event.startsWith("livetiming:")) {
    latestLiveTiming.set(event, {
      payload: clientPayload,
      receivedAt: Date.now(),
    });
  }

  // Remove the clientCount === 0 early return — just always emit
  io.to(resolvedRoom).emit(event, clientPayload);

  console.log(`[WS] → ${event} to room "${resolvedRoom}"`);
};

export const replayLatestLiveTiming = (socket) => {
  const now = Date.now();
  for (const [event, cached] of latestLiveTiming) {
    if (now - cached.receivedAt > LIVE_TIMING_MAX_AGE_MS) {
      latestLiveTiming.delete(event);
      continue;
    }
    socket.emit(event, cached.payload);
  }
};