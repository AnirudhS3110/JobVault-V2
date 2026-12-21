import { afterEach, describe, expect, it } from 'vitest';
import { startTlsFixtureServer, type FixtureHandler, type FixtureServer } from '../../test/fixture-server.js';
import { createShortLinkResolver } from './linkedin-short-link.js';

let server: FixtureServer | undefined;
afterEach(async () => {
  await server?.close();
  server = undefined;
});

/** A resolver whose lnkd.in is a local HTTPS server. */
async function resolverFor(handler: FixtureHandler) {
  const started = await startTlsFixtureServer(handler, 'lnkd.in');
  server = started;
  const resolve = createShortLinkResolver({
    ca: started.ca ?? undefined,
    dns: { resolveHost: () => Promise.resolve(['127.0.0.1']), isAddressAllowed: () => true },
    url: { allowedPorts: new Set([String(started.port)]) },
  });
  return { started, resolve: (path: string) => resolve(`https://lnkd.in:${started.port}${path}`) };
}

describe('createShortLinkResolver', () => {
  it('returns the redirect target without requesting it', async () => {
    const { started, resolve } = await resolverFor((_request, response) => {
      response.writeHead(301, { location: 'https://www.linkedin.com/posts/acme_hiring-1?rcm=x' }).end();
    });

    await expect(resolve('/p/abc')).resolves.toBe('https://www.linkedin.com/posts/acme_hiring-1?rcm=x');
    expect(started.hits).toHaveLength(1);
  });

  it('reads the onward link from the page shown for other sites', async () => {
    const { resolve } = await resolverFor((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/html' });
      response.end(
        '<a href="https://www.linkedin.com">LinkedIn</a>' +
          '<a data-tracking-control-name="external_url_click" href="https://careers.example.com/1?a=1&amp;b=2">Go</a>',
      );
    });

    await expect(resolve('/e_Att')).resolves.toBe('https://careers.example.com/1?a=1&b=2');
  });

  it.each([
    ['an unknown link', 404, ''],
    ['a page without an onward link', 200, '<a href="https://www.linkedin.com">LinkedIn</a>'],
    ['an onward link that is not a URL', 200, '<a data-tracking-control-name="external_url_click" href="/x">Go</a>'],
  ])('returns null for %s', async (_name, status, body) => {
    const { resolve } = await resolverFor((_request, response) => {
      response.writeHead(status, { 'content-type': 'text/html' }).end(body);
    });

    await expect(resolve('/abc')).resolves.toBeNull();
  });

  it('returns null, without a request, when lnkd.in does not resolve to a public address', async () => {
    const resolve = createShortLinkResolver({ dns: { resolveHost: () => Promise.resolve(['127.0.0.1']) } });

    await expect(resolve('https://lnkd.in/abc')).resolves.toBeNull();
  });
});
