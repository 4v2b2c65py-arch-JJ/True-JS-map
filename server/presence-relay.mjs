// Presence relay — minimal WebSocket broadcast server (zero dependencies).
// Clients (src/Presence.ts) send heartbeat beacons {callsign,city,country,x,z,ts};
// every beacon is relayed to all other connected clients. Run:
//   node server/presence-relay.mjs           (PORT env, default 8791)
// Then deploy the web client with VITE_PRESENCE_WS_URL=ws://host:8791
// (use wss:// behind any TLS terminator for the HTTPS Vercel deployment).
// Transports are stateless: liveness = heartbeat freshness on the client.
import http from "node:http";
import { createHash } from "node:crypto";

const PORT = Number(process.env.PORT || 8791);
const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const clients = new Set();

function acceptKey(key) {
  return createHash("sha1").update(key + GUID).digest("base64");
}

function encodeFrame(payload) {
  const data = Buffer.from(payload);
  const len = data.length;
  let header;
  if (len < 126) {
    header = Buffer.from([0x81, len]);
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81; header[1] = 126; header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81; header[1] = 127; header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, data]);
}

function broadcast(text, except) {
  const frame = encodeFrame(text);
  for (const socket of clients) {
    if (socket !== except && !socket.destroyed && socket.writable) {
      socket.write(frame);
    }
  }
}

const server = http.createServer((req, res) => {
  res.writeHead(200, { "content-type": "text/plain" });
  res.end("rj-presence-relay: send websocket beacons\n");
});

server.on("upgrade", (req, socket) => {
  const key = req.headers["sec-websocket-key"];
  if (!key) { socket.destroy(); return; }
  socket.write(
    "HTTP/1.1 101 Switching Protocols\r\n" +
    "Upgrade: websocket\r\n" +
    "Connection: Upgrade\r\n" +
    `Sec-WebSocket-Accept: ${acceptKey(key)}\r\n\r\n`
  );
  clients.add(socket);
  let buffer = Buffer.alloc(0);

  socket.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    // Parse as many complete client frames as available (masked, text/ping/close)
    while (buffer.length >= 2) {
      const opcode = buffer[0] & 0x0f;
      const masked = (buffer[1] & 0x80) !== 0;
      let len = buffer[1] & 0x7f;
      let offset = 2;
      if (len === 126) {
        if (buffer.length < offset + 2) return;
        len = buffer.readUInt16BE(offset); offset += 2;
      } else if (len === 127) {
        if (buffer.length < offset + 8) return;
        len = Number(buffer.readBigUInt64BE(offset)); offset += 8;
      }
      const maskLen = masked ? 4 : 0;
      if (buffer.length < offset + maskLen + len) return;
      const mask = masked ? buffer.subarray(offset, offset + 4) : null;
      const payload = Buffer.from(buffer.subarray(offset + maskLen, offset + maskLen + len));
      if (mask) for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
      buffer = buffer.subarray(offset + maskLen + len);

      if (opcode === 0x8) { socket.end(); return; }
      if (opcode === 0x9) { // ping -> pong (0x8a)
        const pong = Buffer.concat([Buffer.from([0x8a, payload.length]), payload]);
        socket.write(pong);
        continue;
      }
      if (opcode === 0x1) { // text beacon: relay verbatim, validate JSON shape
        const text = payload.toString();
        try {
          const beacon = JSON.parse(text);
          if (typeof beacon.callsign === "string" && typeof beacon.ts === "number") {
            broadcast(text, socket);
          }
        } catch { /* ignore malformed beacons */ }
      }
    }
  });

  const cleanup = () => clients.delete(socket);
  socket.on("close", cleanup);
  socket.on("error", cleanup);
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`rj-presence-relay listening on ws://0.0.0.0:${PORT}`);
});
