import { describe, expect, it } from 'vitest';
import { describePageReader } from './page-reader.js';

describe('the page reader start-up line', () => {
  it('says the polite reader without Chrome', () => {
    expect(describePageReader(null)).toBe('Page reader: polite (JobVaultBot, obeys robots.txt)');
  });

  it.each([
    [true, 'Page reader: Chrome; LinkedIn enabled'],
    [false, 'Page reader: Chrome; LinkedIn disabled'],
  ])('describes the Chrome reader with LinkedIn %s', (linkedIn, line) => {
    expect(describePageReader({ linkedIn })).toBe(line);
  });
});
