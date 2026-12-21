import http from 'node:http';
import https from 'node:https';
import { createGuardedLookup, type GuardedDnsDeps } from './guarded-dns.js';
import { checkUrl, type UrlGuardOptions } from './url-guard.js';

/**
 * A minimal HTTP(S) GET for the few requests the extraction code makes itself (robots.txt now).
 * Every connection uses the pinned lookup from `guarded-dns.ts`, and every redirect hop is
 * checked again with the full URL guard (docs/DECISIONS.md J2). http and https are handled
 * identically; they differ only in the transport and in TLS, which stays verified.
 */

/** Honest identification: no spoofing of a browser or another crawler. */
export const CRAWLER_USER_AGENT = 'JobVaultBot/1.0';
/** The product token site owners write in robots.txt. */
export const CRAWLER_TOKEN = 'jobvaultbot';

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export type GuardedFetchFailure =
  | 'RESTRICTED_SITE'
  | 'URL_NOT_ALLOWED'
  | 'ADDRESS_NOT_ALLOWED'
  | 'TIMEOUT'
  | 'TOO_LARGE'
  | 'TOO_MANY_REDIRECTS'
  | 'UNSUPPORTED_ENCODING'
  | 'NETWORK_ERROR';

export class GuardedFetchError extends Error {
  constructor(
    readonly kind: GuardedFetchFailure,
    message: string,
  ) {
    super(message);
    this.name = 'GuardedFetchError';
  }
}

export interface GuardedResponse {
  status: number;
  contentType: string | null;
  body: string;
  /** The URL that finally answered, after redirects. */
  finalUrl: string;
  /** Where a redirect points; set only with `followRedirects: false`. Not checked in any way. */
  redirectTo?: string;
}

export interface GuardedGetOptions {
  /** Time allowed for the whole fetch, redirects included. Default 5 s. */
  timeoutMs?: number;
  /** Largest body accepted. Default 512 KiB. */
  maxBytes?: number;
  /** Redirects followed. Default 3. */
  maxRedirects?: number;
  /** Set to false to report a redirect in `redirectTo` instead of following it. */
  followRedirects?: boolean;
  /** URL rules applied to the first URL and to every redirect target. */
  url?: UrlGuardOptions;
  /** DNS resolver and address policy. Defaults to the system resolver and "public addresses". */
  dns?: GuardedDnsDeps;
  /** Extra trusted certificate (PEM). Only tests use this; real servers use the system store. */
  ca?: string;
}

async function readBody(response: http.IncomingMessage, maxBytes: number): Promise<string> {
  const declared = Number(response.headers['content-length']);
  if (Number.isFinite(declared) && declared > maxBytes) {
    response.destroy();
    throw new GuardedFetchError('TOO_LARGE', 'Response is too large');
  }

  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of response) {
    const buffer = chunk as Buffer;
    total += buffer.length;
    if (total > maxBytes) {
      response.destroy();
      throw new GuardedFetchError('TOO_LARGE', 'Response is too large');
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function requestOnce(
  url: URL,
  signal: AbortSignal,
  options: GuardedGetOptions,
): Promise<http.IncomingMessage> {
  const transport = url.protocol === 'https:' ? https : http;
  const requestOptions: https.RequestOptions = {
    method: 'GET',
    agent: false, // a fresh connection per request: nothing is reused across hosts or hops
    signal,
    lookup: createGuardedLookup(options.dns),
    headers: {
      'user-agent': CRAWLER_USER_AGENT,
      accept: 'text/plain, text/*;q=0.5',
      'accept-encoding': 'identity',
      connection: 'close',
    },
    ...(options.ca ? { ca: options.ca } : {}),
  };

  return new Promise((resolve, reject) => {
    const request = transport.request(url, requestOptions, resolve);
    request.on('error', reject);
    request.end();
  });
}

/** Maps any failure to a `GuardedFetchError` whose message never contains the URL or an address. */
function toFetchError(error: unknown, signal: AbortSignal): GuardedFetchError {
  if (error instanceof GuardedFetchError) {
    return error;
  }
  if (signal.aborted) {
    return new GuardedFetchError('TIMEOUT', 'The request took too long');
  }
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  if (code === 'ERR_ADDRESS_NOT_ALLOWED') {
    return new GuardedFetchError('ADDRESS_NOT_ALLOWED', 'Host does not resolve to a public address');
  }
  return new GuardedFetchError('NETWORK_ERROR', `The request failed${code ? ` (${code})` : ''}`);
}

/**
 * Fetches `rawUrl` as text. Throws `GuardedFetchError` for anything unsafe, too slow, too large
 * or unreachable; an HTTP error status is returned as a response, not thrown.
 */
export async function guardedGet(rawUrl: string, options: GuardedGetOptions = {}): Promise<GuardedResponse> {
  const maxBytes = options.maxBytes ?? 512 * 1024;
  const maxRedirects = options.maxRedirects ?? 3;
  const signal = AbortSignal.timeout(options.timeoutMs ?? 5000);

  let current = rawUrl;
  try {
    for (let hop = 0; ; hop += 1) {
      const check = checkUrl(current, options.url);
      if (!check.ok) {
        throw new GuardedFetchError(
          check.reason === 'SITE_RESTRICTED' ? 'RESTRICTED_SITE' : 'URL_NOT_ALLOWED',
          'The URL is not allowed',
        );
      }

      const response = await requestOnce(check.url, signal, options);
      const status = response.statusCode ?? 0;
      const location = response.headers.location;

      if (REDIRECT_STATUSES.has(status) && location) {
        response.resume();
        if (options.followRedirects === false) {
          const redirectTo = new URL(location, check.url).href;
          return { status, contentType: null, body: '', finalUrl: check.url.href, redirectTo };
        }
        if (hop >= maxRedirects) {
          throw new GuardedFetchError('TOO_MANY_REDIRECTS', 'Too many redirects');
        }
        current = new URL(location, check.url).href;
        continue;
      }

      const encoding = response.headers['content-encoding'];
      if (encoding && encoding !== 'identity') {
        response.destroy();
        throw new GuardedFetchError('UNSUPPORTED_ENCODING', 'Response is compressed');
      }

      return {
        status,
        contentType: response.headers['content-type'] ?? null,
        body: await readBody(response, maxBytes),
        finalUrl: check.url.href,
      };
    }
  } catch (error) {
    throw toFetchError(error, signal);
  }
}
