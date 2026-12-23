import { beforeEach, describe, expect, it } from 'vitest'
import { installPostIdBridge } from './page-ids'

function bridge(win: Window = window): void {
  installPostIdBridge(win)
}

function cardWithProps(build?: (card: Element) => void): Element {
  document.body.innerHTML = '<div role="listitem" componentkey="update-card-x"><button>Like</button></div>'
  const card = document.querySelector('[role="listitem"]')
  if (!card) throw new Error('fixture card missing')
  build?.(card)
  return card
}

function setProps(el: Element, key: string, value: unknown): void {
  ;(el as unknown as Record<string, unknown>)[key] = value
}

function dispatch(card: Element): string | null {
  card.dispatchEvent(new CustomEvent('jobvault:post-id', { bubbles: true }))
  const value = card.getAttribute('data-jobvault-id')
  card.removeAttribute('data-jobvault-id')
  return value
}

beforeEach(() => {
  document.body.innerHTML = ''
  bridge()
})

describe('page-ids bridge', () => {
  it('answers with a sure own-context post URN, ignoring other URNs that appear more often', () => {
    const card = cardWithProps((el) => {
      const other = document.createElement('div')
      el.prepend(other)
      setProps(other, '__reactProps$abc', {
        children: { props: { id: 'urn:li:activity:7000000000000000001', alt: 'urn:li:activity:7000000000000000001' } },
      })
      setProps(el.querySelector('button') as Element, '__reactProps$abc', {
        children: {
          props: {
            stateKey: 'reactionsCount-urn:li:activity:7300000000000000009',
          },
        },
      })
    })
    expect(dispatch(card)).toBe('own:urn:li:activity:7300000000000000009')
  })

  it('answers with a guess when no own context exists', () => {
    const card = cardWithProps((el) => {
      const a = document.createElement('div')
      const b = document.createElement('div')
      el.append(a, b)
      setProps(a, '__reactProps$1', { props: { entity: 'urn:li:activity:7000000000000000002' } })
      setProps(a, '__reactProps$2', { props: { entity: 'urn:li:activity:7000000000000000002' } })
      setProps(b, '__reactProps$3', { props: { entity: 'urn:li:activity:7000000000000000003' } })
    })
    expect(dispatch(card)).toBe('guess:urn:li:activity:7000000000000000002')
  })

  it('ignores comment URNs and never touches the page or sends messages', () => {
    const card = cardWithProps((el) => {
      const child = document.createElement('div')
      el.append(child)
      setProps(child, '__reactProps$abc', {
        props: { stateKey: 'replaceableComment_urn:li:comment:(activity:7000000000000000004,1)' },
      })
    })
    expect(dispatch(card)).toBeNull()
    expect(card.hasAttribute('data-jobvault-id')).toBe(false)
  })

  it('only installs once per window', () => {
    const doc = document
    doc.body.innerHTML = '<div role="listitem"></div>'
    const card = doc.querySelector('[role="listitem"]') as Element
    setProps(card, '__reactProps$x', { props: { id: 'urn:li:share:7300000000000000005' } })
    installPostIdBridge(window)
    installPostIdBridge(window)
    expect((window as unknown as Record<string, unknown>).__jobvaultPostIdBridge).toBe(true)
    card.dispatchEvent(new CustomEvent('jobvault:post-id', { bubbles: true }))
    expect(card.getAttribute('data-jobvault-id')).toBe('guess:urn:li:share:7300000000000000005')
  })
})
