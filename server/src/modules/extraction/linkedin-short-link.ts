import * as cheerio from 'cheerio';
import { guardedGet, type GuardedGetOptions } from './guarded-http.js';

/** Finds where a `lnkd.in` link leads, or null when LinkedIn does not say. Never throws. */
export type ShortLinkResolver = (shortUrl: string) => Promise<string | null>;

/** LinkedIn shows a "you are leaving LinkedIn" page for other sites; this is its link onwards. */
const EXTERNAL_LINK = 'a[data-tracking-control-name="external_url_click"]';

/**
 * Asks lnkd.in once and does not follow the answer: the destination is untrusted, so the
 * processor checks it like any submitted URL before anything opens it (docs/DECISIONS.md Y7).
 */
export function createShortLinkResolver(options: Pick<GuardedGetOptions, 'dns' | 'ca' | 'url'> = {}): ShortLinkResolver {
  return async (shortUrl) => {
    try {
      const answer = await guardedGet(shortUrl, {
        ...options,
        url: { ...options.url, allowLinkedIn: true },
        followRedirects: false,
      });
      if (answer.redirectTo) {
        return answer.redirectTo;
      }
      const href = answer.status === 200 ? cheerio.load(answer.body)(EXTERNAL_LINK).first().attr('href') : undefined;
      return href && URL.canParse(href) ? href : null;
    } catch {
      return null; // unreachable, too slow or refused: the task fails as "could not be opened"
    }
  };
}
