/**
 * In-page post-ID reader (MAIN world), adapted from ScrollCollector's `linkedin-urn-bridge.js`
 * (PolyForm Noncommercial 1.0.0). It reads React props already on the card and answers the
 * content script's `jobvault:post-id` event by putting `data-jobvault-id` on that card for a
 * moment. It calls no page function, sends nothing and keeps no state on the page.
 */

interface BridgeWindow extends Window {
  __jobvaultPostIdBridge?: boolean
}

const URN_RE = /urn:li:(?:activity|share|ugcPost):\d+/
const OWN_CONTEXT_RE =
  /(?:^|[^a-z])(reactionsCount|reaction|socialActivity|socialDetail|identitySwitcherActorContext|feedUpdate|updateActions)[A-Za-z]*-urn:li:/i
const OWN_KEYS = new Set(['selectedReactionStateKey', 'updateUrn'])
const MAX_ELEMENTS = 400
const MAX_DEPTH = 8
const MAX_NODES = 4000

function propsOf(el: Element): object[] {
  const out: object[] = []
  const record = el as unknown as Record<string, unknown>
  for (const key of Object.keys(record)) {
    if (!key.startsWith('__reactProps')) continue
    const value = record[key]
    if (value && typeof value === 'object') out.push(value)
  }
  return out
}

function scanProps(props: object, counts: Map<string, number>, budget: { nodes: number }): string | null {
  const seen = new Set<object>()
  const stack: [object, number][] = [[props, 0]]
  while (stack.length > 0 && budget.nodes < MAX_NODES) {
    const item = stack.pop()
    if (!item) break
    const [obj, depth] = item
    if (!obj || seen.has(obj) || obj instanceof Node) continue
    seen.add(obj)
    budget.nodes += 1
    let keys: string[]
    try {
      keys = Object.keys(obj).slice(0, 80)
    } catch {
      continue
    }
    for (const key of keys) {
      if (key === '_owner' || key === 'return' || key === 'stateNode') continue
      let value: unknown
      try {
        value = (obj as Record<string, unknown>)[key]
      } catch {
        continue
      }
      if (typeof value === 'string') {
        const match = URN_RE.exec(value)
        if (!match) continue
        if (OWN_KEYS.has(key) || OWN_CONTEXT_RE.test(value)) return match[0]
        counts.set(match[0], (counts.get(match[0]) ?? 0) + 1)
      } else if (value && typeof value === 'object' && depth < MAX_DEPTH) {
        stack.push([value, depth + 1])
      }
    }
  }
  return null
}

function findCardUrn(card: Element): { urn: string; sure: boolean } | null {
  const elements = [card, ...Array.from(card.querySelectorAll('*'))]
  const counts = new Map<string, number>()
  const budget = { nodes: 0 }
  for (let i = 0; i < elements.length && i < MAX_ELEMENTS; i++) {
    const el = elements[i]
    if (!el) break
    for (const props of propsOf(el)) {
      const own = scanProps(props, counts, budget)
      if (own) return { urn: own, sure: true }
    }
    if (budget.nodes >= MAX_NODES) break
  }
  let best: string | null = null
  let bestCount = 0
  for (const [urn, count] of counts) {
    if (count > bestCount) {
      best = urn
      bestCount = count
    }
  }
  return best ? { urn: best, sure: false } : null
}

export function installPostIdBridge(win: Window = window): void {
  const bridgeWindow = win as BridgeWindow
  if (bridgeWindow.__jobvaultPostIdBridge) return
  bridgeWindow.__jobvaultPostIdBridge = true

  win.document.addEventListener(
    'jobvault:post-id',
    (event) => {
      const target = event.target
      if (!(target instanceof Element)) return
      const found = findCardUrn(target)
      if (!found) return
      target.setAttribute('data-jobvault-id', `${found.sure ? 'own' : 'guess'}:${found.urn}`)
    },
    true,
  )
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  installPostIdBridge(window)
}
