/** The start-up line that tells the operator which reader opens pages. */
export function describePageReader(chromeReader: { linkedIn: boolean } | null, hasBackup = false): string {
  if (!chromeReader) {
    return 'Page reader: polite (JobVaultBot, obeys robots.txt)';
  }
  const linkedIn = chromeReader.linkedIn ? 'enabled' : 'disabled';
  return `Page reader: Chrome; LinkedIn ${linkedIn}${hasBackup ? '; Crawl4AI as backup' : ''}`;
}
