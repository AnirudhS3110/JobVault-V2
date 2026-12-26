/** Stable short hash for posts without a link (same shape as the LinkedIn scanner). */

export function hashText(text: string): string {
  const normalized = text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 400)
  let h1 = 5381
  let h2 = 0x811c9dc5
  for (let i = 0; i < normalized.length; i += 1) {
    const code = normalized.charCodeAt(i)
    h1 = ((h1 << 5) + h1 + code) | 0
    h2 ^= code
    h2 = Math.imul(h2, 0x01000193)
  }
  return `${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}`
}
