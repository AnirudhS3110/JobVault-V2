import type { Crawl4aiConfig } from '../config/worker-env.js';

/** The start-up line that tells the operator which readers open pages. */
export function describePageReader(crawl4ai: Pick<Crawl4aiConfig, 'linkedIn'> | null): string {
  if (!crawl4ai) {
    return 'Page reader: Playwright only';
  }
  return `Page reader: Crawl4AI first, Playwright as backup; LinkedIn ${crawl4ai.linkedIn ? 'enabled' : 'disabled'}`;
}
