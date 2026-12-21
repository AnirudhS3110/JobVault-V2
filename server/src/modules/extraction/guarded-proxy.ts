import { createServer, request as httpRequest, type IncomingMessage, type ServerResponse } from 'node:http';
import { connect, type AddressInfo, type Socket } from 'node:net';
import { createGuardedLookup, type GuardedDnsDeps } from './guarded-dns.js';
import { checkUrl } from './url-guard.js';

/**
 * The browser's only route to the network (docs/DECISIONS.md J6).
 *
 * Why it exists: Chromium resolves DNS itself, after our request checks have run, so a hostname
 * could answer our check with a public address and then answer the browser with 127.0.0.1 or a
 * cloud metadata address (DNS rebinding). This proxy resolves each host once with the same
 * guarded lookup the robots.txt fetch uses, requires every address to be public, and connects
 * only to an address it validated. It also re-applies the restricted-domain and port rules to
 * every request, and caps the bytes one task may download.
 *
 * One proxy serves one task and listens on loopback only.
 */

export interface GuardedProxyOptions {
  dns?: GuardedDnsDeps;
  extraRestrictedDomains?: readonly string[];
  allowedPorts?: ReadonlySet<string>;
  /** Let linkedin.com and its subdomains through for a LinkedIn task. Off by default. */
  allowLinkedInHosts?: boolean;
  /** Total bytes (both directions) the task may transfer before connections are cut. */
  maxBytes?: number;
  idleTimeoutMs?: number;
}

export interface GuardedProxy {
  port: number;
  stats(): { blocked: number; bytes: number; exceeded: boolean };
  close(): Promise<void>;
}

const DEFAULT_MAX_BYTES = 15 * 1024 * 1024;
const DEFAULT_IDLE_TIMEOUT_MS = 30_000;
const HOP_BY_HOP = ['proxy-connection', 'proxy-authorization', 'connection', 'keep-alive', 'te', 'trailer', 'upgrade'];

function stripBrackets(hostname: string): string {
  return hostname.startsWith('[') && hostname.endsWith(']') ? hostname.slice(1, -1) : hostname;
}

export async function startGuardedProxy(options: GuardedProxyOptions = {}): Promise<GuardedProxy> {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const idleTimeoutMs = options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
  const lookup = createGuardedLookup(options.dns);
  const sockets = new Set<Socket>();
  let blocked = 0;
  let bytes = 0;
  let exceeded = false;

  function allowed(url: string): boolean {
    const check = checkUrl(url, {
      extraRestrictedDomains: options.extraRestrictedDomains,
      allowedPorts: options.allowedPorts,
      allowLinkedInHosts: options.allowLinkedInHosts,
    });
    if (!check.ok) {
      blocked += 1;
    }
    return check.ok;
  }

  function count(chunk: Buffer): void {
    bytes += chunk.length;
    if (bytes > maxBytes && !exceeded) {
      exceeded = true;
      sockets.forEach((socket) => socket.destroy());
    }
  }

  function handlePlainHttp(req: IncomingMessage, res: ServerResponse): void {
    let target: URL;
    try {
      target = new URL(req.url ?? '');
    } catch {
      res.writeHead(400).end();
      return;
    }
    // Only absolute http:// URLs are proxied. https:// reaches us as CONNECT.
    if (target.protocol !== 'http:' || !allowed(target.href)) {
      res.writeHead(403).end();
      return;
    }

    const headers = { ...req.headers };
    HOP_BY_HOP.forEach((name) => delete headers[name]);
    const upstream = httpRequest({
      host: stripBrackets(target.hostname),
      port: target.port ? Number(target.port) : 80,
      method: req.method,
      path: `${target.pathname}${target.search}`,
      headers,
      lookup,
      agent: false,
      timeout: idleTimeoutMs,
    });
    upstream.on('socket', (socket) => {
      sockets.add(socket);
      socket.once('close', () => sockets.delete(socket));
    });
    upstream.on('response', (response) => {
      response.on('data', count);
      res.writeHead(response.statusCode ?? 502, response.headers);
      response.pipe(res);
    });
    // The error can name the address that was refused; the browser only needs to know it failed.
    upstream.on('error', () => {
      if (!res.headersSent) {
        res.writeHead(502);
      }
      res.end();
    });
    upstream.on('timeout', () => upstream.destroy());
    req.on('data', count);
    req.pipe(upstream);
  }

  function handleConnect(req: IncomingMessage, client: Socket, head: Buffer): void {
    let target: URL;
    try {
      target = new URL(`https://${req.url ?? ''}`);
    } catch {
      client.end('HTTP/1.1 400 Bad Request\r\n\r\n');
      return;
    }
    if (!allowed(target.href)) {
      client.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      return;
    }

    const upstream = connect({
      host: stripBrackets(target.hostname),
      port: target.port ? Number(target.port) : 443,
      lookup,
    });
    sockets.add(upstream);
    upstream.once('close', () => sockets.delete(upstream));
    upstream.setTimeout(idleTimeoutMs, () => upstream.destroy());

    upstream.once('connect', () => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length > 0) {
        upstream.write(head);
      }
      upstream.on('data', count);
      client.on('data', count);
      upstream.pipe(client);
      client.pipe(upstream);
    });
    upstream.once('error', () => {
      if (client.writable && !client.destroyed) {
        client.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
      }
    });
    client.once('error', () => upstream.destroy());
    client.once('close', () => upstream.destroy());
  }

  const server = createServer(handlePlainHttp);
  server.on('connect', handleConnect);
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
    socket.setTimeout(idleTimeoutMs, () => socket.destroy());
  });
  server.on('clientError', (_error, socket) => socket.destroy());

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  return {
    port: (server.address() as AddressInfo).port,
    stats: () => ({ blocked, bytes, exceeded }),
    close: () =>
      new Promise<void>((resolve) => {
        sockets.forEach((socket) => socket.destroy());
        server.close(() => resolve());
      }),
  };
}
