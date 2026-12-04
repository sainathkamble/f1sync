import axios from "axios";
import WebSocket from "ws";
import zlib from "zlib";
import { publishToChannel } from "../services/cache.service.js";
import { CHANNELS } from "../services/cache.service.js";
import { LIVETIMING_TOPICS } from "../constants.js";

function decompressMaybe(topic, data) {
  if (!topic || !topic.endsWith(".z") || typeof data !== "string") return Promise.resolve(data);

  return new Promise((resolve) => {
    const buf = Buffer.from(data, "base64");
    zlib.inflate(buf, (err, result) => {
      if (!err) {
        try {
          resolve(JSON.parse(result.toString()));
        } catch {
          resolve(data);
        }
        return;
      }

      zlib.inflateRaw(buf, (err2, result2) => {
        if (!err2) {
          try {
            resolve(JSON.parse(result2.toString()));
          } catch {
            resolve(data);
          }
          return;
        }

        resolve(data);
      });
    });
  });
}

// function decompressMaybe(topic, data) {
//   if (!topic || !topic.endsWith(".z") || typeof data !== "string")
//     return Promise.resolve(data);

//   return new Promise((resolve) => {
//     const buf = Buffer.from(data, "base64");

//     // F1 feed uses raw deflate — inflateRaw must go first
//     zlib.inflateRaw(buf, (err, result) => {
//       if (!err) {
//         try { return resolve(JSON.parse(result.toString())); }
//         catch { return resolve(data); }
//       }

//       zlib.inflate(buf, (err2, result2) => {
//         if (!err2) {
//           try { return resolve(JSON.parse(result2.toString())); }
//           catch { return resolve(data); }
//         }

//         zlib.gunzip(buf, (err3, result3) => {
//           if (!err3) {
//             try { return resolve(JSON.parse(result3.toString())); }
//             catch {}
//           }
//           console.error(`[decompress] All methods failed for topic: ${topic}`);
//           resolve(data);
//         });
//       });
//     });
//   });
// }

async function negotiate() {
  const url =
    "https://livetiming.formula1.com/signalrcore/negotiate?negotiateVersion=1";

  try {
    const resp = await axios.post(url, null, {
      headers: {
        "User-Agent": "BestHTTP",
        "Accept-Encoding": "gzip, identity",
      },
    });

    const token = resp.data?.connectionToken;
    if (!token) {
      throw new Error(
        "F1 SignalR Core negotiation returned no connection token",
      );
    }

    const setCookies = resp.headers["set-cookie"] ?? [];
    const cookie = (Array.isArray(setCookies) ? setCookies : [setCookies])
      .map((value) => value.split(";")[0])
      .filter((value) => /^(AWSALB|AWSALBCORS)=/.test(value))
      .join("; ");

    return { token, cookie };
  } catch (err) {
    console.error("[negotiate] status:", err?.response?.status);
    console.error("[negotiate] body:", err?.response?.data);
    throw err;
  }
}

async function connectAndStream({ token, cookie, onTopic }) {
  const url = `wss://livetiming.formula1.com/signalrcore?id=${encodeURIComponent(token)}`;
  const headers = { "User-Agent": "BestHTTP" };
  if (cookie) headers.Cookie = cookie;

  const sock = new WebSocket(url, { headers });

  return new Promise((resolve, reject) => {
    let handshakeComplete = false;
    let messageBuffer = "";
    let messageQueue = Promise.resolve();
    let pingInterval;
    let handshakeTimeout;
    let settled = false;

    const clearTimers = () => {
      clearInterval(pingInterval);
      clearTimeout(handshakeTimeout);
    };

    const fail = (err) => {
      if (settled) return;
      settled = true;
      clearTimers();
      sock.terminate();
      reject(err);
    };

    const publishSnapshot = async (snapshot) => {
      if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot))
        return;
      for (const [topic, data] of Object.entries(snapshot)) {
        if (data == null) continue;
        const decoded = await decompressMaybe(topic, data);
        await onTopic(topic, decoded, null);
      }
    };

    const handleFrame = async (frame) => {
      let msg;
      try {
        msg = JSON.parse(frame);
      } catch {
        throw new Error("F1 SignalR Core sent an invalid JSON frame");
      }

      if (!handshakeComplete) {
        if (msg.error)
          throw new Error(`F1 SignalR Core handshake failed: ${msg.error}`);
        handshakeComplete = true;
        clearTimeout(handshakeTimeout);
        sock.send(
          `${JSON.stringify({
            type: 1,
            target: "Subscribe",
            arguments: [LIVETIMING_TOPICS],
            invocationId: "1",
          })}\x1e`,
        );
        pingInterval = setInterval(() => {
          if (sock.readyState === WebSocket.OPEN) sock.send('{"type":6}\x1e');
        }, 15000);
        return;
      }

      if (
        msg.type === 1 &&
        msg.target?.toLowerCase() === "feed" &&
        Array.isArray(msg.arguments)
      ) {
        const [topic, data, timestamp] = msg.arguments;
        if (typeof topic !== "string") return;
        const decoded = await decompressMaybe(topic, data);
        await onTopic(topic, decoded, timestamp);
      } else if (msg.type === 3 && msg.invocationId === "1") {
        await publishSnapshot(msg.result);
      }
    };

    sock.on("open", () => {
      handshakeTimeout = setTimeout(
        () =>
          fail(new Error("Timed out waiting for F1 SignalR Core handshake")),
        10000,
      );
      sock.send('{"protocol":"json","version":1}\x1e');
    });

    sock.on("message", (raw) => {
      messageBuffer += raw.toString();
      const frames = messageBuffer.split("\x1e");
      messageBuffer = frames.pop();

      for (const frame of frames) {
        if (!frame) continue;
        messageQueue = messageQueue
          .then(() => (settled ? undefined : handleFrame(frame)))
          .catch(fail);
      }
    });

    sock.on("unexpected-response", (_request, response) => {
      response.resume();
      fail(
        new Error(
          `F1 SignalR Core WebSocket upgrade rejected: ${response.statusCode}`,
        ),
      );
    });

    sock.on("close", (code, reason) => {
      clearTimers();
      if (settled) return;
      settled = true;
      if (code === 1000) {
        resolve();
      } else {
        reject(
          new Error(
            `F1 SignalR Core websocket closed (${code}): ${reason.toString()}`,
          ),
        );
      }
    });

    sock.on("error", fail);
  });
}

/**
 * Starts official F1 live timing websocket and forwards messages to frontend via Redis pub/sub.
 * Frontend clients should join the Socket.IO room "livetiming".
 */
export async function startLiveTimingForwarder() {
  const loop = async () => {
    const { token, cookie } = await negotiate();

    await connectAndStream({
      token,
      cookie,
      onTopic: async (topic, data, timestamp) => {
        if (topic.endsWith(".z")) console.log(`[LiveTiming] ${topic} decoded type: ${typeof data}, isObject: ${typeof data === "object"}`);
        console.debug(`[LiveTiming] topic: ${topic}, dataType: ${typeof data}, dataLen: ${Array.isArray(data) ? data.length : data ? Object.keys(data).length : 0}`);
        const ts = timestamp || new Date().toISOString();
        await publishToChannel(CHANNELS.livetiming(topic), {
          event: `livetiming:${topic}`,
          room: "livetiming",
          data,
          timestamp: ts,
        });
      },
    });
  };

  // keep reconnecting forever
  // eslint-disable-next-line no-constant-condition
  while (true) {
    try {
      await loop();
      // Reconnect after the socket closes.
      await new Promise((r) => setTimeout(r, 5000));
    } catch (err) {
      console.error("[LiveTiming] Forwarder error:", err?.message ?? err);
      await new Promise((r) => setTimeout(r, 10000));
    }
  }
}

