import { describe, expect, it } from 'vitest';
import { describePageReader } from './page-reader.js';

describe('the page reader start-up line', () => {
  it('says Playwright only without Crawl4AI', () => {
    expect(describePageReader(null)).toBe('Page reader: Playwright only');
  });

  it.each([
    [true, 'Page reader: Crawl4AI first, Playwright as backup; LinkedIn enabled'],
    [false, 'Page reader: Crawl4AI first, Playwright as backup; LinkedIn disabled'],
  ])('describes Crawl4AI first with LinkedIn %s', (linkedIn, line) => {
    expect(describePageReader({ linkedIn })).toBe(line);
  });
});
