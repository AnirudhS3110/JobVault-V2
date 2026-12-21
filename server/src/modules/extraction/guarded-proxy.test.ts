import { request as httpRequest } from 'node:http';
import { connect } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startFixtureServer, type FixtureServer } from '../../test/fixture-server.js';
import type { GuardedDnsDeps } from './guarded-dns.js';
import { startGuardedProxy, type GuardedProxy } from './guarded-proxy.js';

// The fixture lives on loopback, which production policy refuses. These tests widen only the
// address policy (loopback is allowed) and the port list; everything else is the real policy.
const HOST = 'jobs.fixture.test';
const PUBLIC_LOOKING = '93.184.216.34';

let fixture: FixtureServer;
let proxy: GuardedProxy;

function loopbackDns(): GuardedDnsDeps {
  return {
    resolveHost: (hostname) => Promise.resolve(hostname === HOST ? ['127.0.0.1'] : [PUBLIC_LOOKING]),
    isAddressAllowed: (address) => address === '127.0.0.1',
  };
}

async function start(options: Parameters<typeof startGuardedProxy>[0] = {}): Promise<GuardedProxy> {
  proxy = await startGuardedProxy({ dns: loopbackDns(), allowedPorts: new Set([String(fixture.port)]), ...options });
  return proxy;
}

/** A request the way a browser sends it to an HTTP proxy: absolute URL in the request line. */
function viaProxy(target: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port: proxy.port, method: 'GET', path: target }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('close', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString() }));
    });
    req.on('error', reject);
    req.end();
  });
}

function connectVia(target: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host: '127.0.0.1', port: proxy.port }, () => {
      socket.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`);
    });
    let received = '';
    socket.on('data', (chunk: Buffer) => {
      received += chunk.toString();
      if (received.includes('\r\n\r\n')) {
        socket.destroy();
        resolve(received.split('\r\n')[0] ?? '');
      }
    });
    socket.on('error', reject);
  });
}

beforeEach(async () => {
  fixture = await startFixtureServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<h1>fixture</h1>');
  });
});
afterEach(async () => {
  await proxy.close();
  await fixture.close();
});

describe('allowed traffic', () => {
  it('forwards a plain HTTP request to a validated address', async () => {
    await start();

    const res = await viaProxy(`http://${HOST}:${fixture.port}/page`);

    expect(res).toEqual({ status: 200, body: '<h1>fixture</h1>' });
    expect(fixture.hits).toHaveLength(1);
    expect(proxy.stats()).toMatchObject({ blocked: 0, exceeded: false });
  });

  it('opens a CONNECT tunnel to a validated address', async () => {
    await start();

    const status = await connectVia(`${HOST}:${fixture.port}`);

    expect(status).toBe('HTTP/1.1 200 Connection Established');
  });
});

describe('refused traffic', () => {
  it.each([
    ['LinkedIn', 'http://www.linkedin.com/jobs/view/1'],
    ['a short link', 'http://lnkd.in/x'],
    ['an IP literal', 'http://127.0.0.1/'],
    ['a metadata address', 'http://169.254.169.254/latest/meta-data/'],
    ['localhost', 'http://localhost/'],
    ['a disallowed port', `http://${HOST}:8080/`],
  ])('refuses %s with 403 and never contacts anything', async (_label, target) => {
    await start();

    const res = await viaProxy(target);

    expect(res.status).toBe(403);
    expect(fixture.hits).toHaveLength(0);
    expect(proxy.stats().blocked).toBe(1);
  });

  it('refuses a CONNECT to a restricted site, an IP literal, or the wrong port', async () => {
    await start();

    expect(await connectVia('www.linkedin.com:443')).toBe('HTTP/1.1 403 Forbidden');
    expect(await connectVia('169.254.169.254:443')).toBe('HTTP/1.1 403 Forbidden');
    expect(await connectVia(`${HOST}:9999`)).toBe('HTTP/1.1 403 Forbidden');
    expect(proxy.stats().blocked).toBe(3);
  });

  it('refuses domains added through configuration', async () => {
    await start({ extraRestrictedDomains: ['fixture.test'] });

    expect((await viaProxy(`http://${HOST}:${fixture.port}/`)).status).toBe(403);
    expect(fixture.hits).toHaveLength(0);
  });

  it('rejects requests that are not proxy requests', async () => {
    await start();

    expect((await viaProxy('/just-a-path')).status).toBe(400);
  });
});

describe('LinkedIn hosts option', () => {
  const linkedInDns = (): GuardedDnsDeps => ({
    resolveHost: (hostname) => Promise.resolve(hostname.endsWith('linkedin.com') ? ['127.0.0.1'] : []),
    isAddressAllowed: (address) => address === '127.0.0.1',
  });

  it('is off by default', async () => {
    await start({ dns: linkedInDns() });

    expect((await viaProxy(`http://www.linkedin.com:${fixture.port}/jobs/view/1`)).status).toBe(403);
    expect(fixture.hits).toHaveLength(0);
  });

  it('admits a LinkedIn host when the task turns it on, and still refuses lnkd.in and blocked domains', async () => {
    await start({ dns: linkedInDns(), allowLinkedInHosts: true });

    expect((await viaProxy(`http://www.linkedin.com:${fixture.port}/jobs/view/1`)).status).toBe(200);
    expect((await viaProxy(`http://in.linkedin.com:${fixture.port}/jobs/view/1`)).status).toBe(200);
    expect((await viaProxy(`http://lnkd.in:${fixture.port}/abc`)).status).toBe(403);
    expect(fixture.hits).toHaveLength(2);
    await proxy.close();
    await start({ dns: linkedInDns(), allowLinkedInHosts: true, extraRestrictedDomains: ['linkedin.com'] });
    expect((await viaProxy(`http://www.linkedin.com:${fixture.port}/jobs/view/1`)).status).toBe(403);
    expect(fixture.hits).toHaveLength(2);
  });
});

describe('DNS rebinding', () => {
  it('refuses a host if any address it resolves to is not allowed, and never connects', async () => {
    await start({
      dns: {
        resolveHost: () => Promise.resolve(['127.0.0.1', '10.0.0.5']),
        isAddressAllowed: (address) => address === '127.0.0.1',
      },
    });

    const res = await viaProxy(`http://${HOST}:${fixture.port}/`);

    expect(res.status).toBe(502);
    expect(fixture.hits).toHaveLength(0);
  });

  it('validates again on every connection: a host that turns private on the second lookup is refused', async () => {
    let lookups = 0;
    await start({
      dns: {
        resolveHost: () => Promise.resolve(++lookups === 1 ? ['127.0.0.1'] : ['169.254.169.254']),
        isAddressAllowed: (address) => address === '127.0.0.1',
      },
    });

    const first = await viaProxy(`http://${HOST}:${fixture.port}/`);
    const second = await viaProxy(`http://${HOST}:${fixture.port}/`);

    expect(first.status).toBe(200);
    expect(second.status).toBe(502);
    expect(fixture.hits).toHaveLength(1);
  });

  it('refuses a CONNECT whose host resolves to a private address', async () => {
    await start({
      dns: { resolveHost: () => Promise.resolve(['10.0.0.5']), isAddressAllowed: () => false },
    });

    const status = await connectVia(`${HOST}:${fixture.port}`);

    expect(status).toBe('HTTP/1.1 502 Bad Gateway');
  });

  it('applies the real policy by default: a loopback target is refused even if the name looks fine', async () => {
    proxy = await startGuardedProxy({
      allowedPorts: new Set([String(fixture.port)]),
      dns: { resolveHost: () => Promise.resolve(['127.0.0.1']) },
    });

    const res = await viaProxy(`http://${HOST}:${fixture.port}/`);

    expect(res.status).toBe(502);
    expect(fixture.hits).toHaveLength(0);
  });
});

describe('resource limits', () => {
  it('cuts the connection and reports it once a task downloads more than its cap', async () => {
    await fixture.close();
    fixture = await startFixtureServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('x'.repeat(200_000));
    });
    await start({ maxBytes: 10_000 });

    await viaProxy(`http://${HOST}:${fixture.port}/big`).catch(() => undefined);

    expect(proxy.stats().exceeded).toBe(true);
  });

  it('closes cleanly with connections still open', async () => {
    await start();
    const socket = connect({ host: '127.0.0.1', port: proxy.port });
    await new Promise((resolve) => socket.once('connect', resolve));

    await expect(proxy.close()).resolves.toBeUndefined();
  });
});
