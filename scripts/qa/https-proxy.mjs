// HTTPS front for the local QA stack. Terminates TLS and forwards HTTP and WebSocket upgrades to a loopback port.
// Usage: node scripts/qa/https-proxy.mjs <listenPort> <targetPort> <certDir>
// Local QA only. The production app is unchanged; this stands in for the platform's TLS terminator.
import { readFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { join } from 'node:path';

const [listenPort, targetPort, certDir] = process.argv.slice(2);
const options = {
  key: readFileSync(join(certDir, 'qa-server.key')),
  cert: readFileSync(join(certDir, 'qa-server.crt')),
};

const server = https.createServer(options, (req, res) => {
  const upstream = http.request({
    host: '127.0.0.1',
    port: Number(targetPort),
    method: req.method,
    path: req.url,
    headers: { ...req.headers, host: req.headers.host },
  }, (up) => {
    res.writeHead(up.statusCode ?? 502, up.headers);
    up.pipe(res);
  });
  upstream.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end('upstream unavailable'); });
  req.pipe(upstream);
});

server.on('upgrade', (req, socket, head) => {
  const upstream = net.connect(Number(targetPort), '127.0.0.1', () => {
    const headerLines = Object.entries(req.headers).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : v}`);
    upstream.write(`${req.method} ${req.url} HTTP/${req.httpVersion}\r\n${headerLines.join('\r\n')}\r\n\r\n`);
    if (head?.length) upstream.write(head);
    socket.pipe(upstream).pipe(socket);
  });
  upstream.on('error', () => socket.destroy());
  socket.on('error', () => upstream.destroy());
});

server.listen(Number(listenPort), '127.0.0.1', () => console.log(`https proxy ${listenPort} -> ${targetPort}`));
