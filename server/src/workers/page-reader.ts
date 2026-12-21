/** The start-up line that tells the operator which reader opens pages. */
export function describePageReader(chromeReader: { linkedIn: boolean } | null): string {
  if (!chromeReader) {
    return 'Page reader: polite (JobVaultBot, obeys robots.txt)';
  }
  return `Page reader: Chrome; LinkedIn ${chromeReader.linkedIn ? 'enabled' : 'disabled'}`;
}
