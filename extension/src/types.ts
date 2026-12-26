export type PostKind = 'POST' | 'JOB' | 'PAGE'
export type Audience = 'PUBLIC' | 'LIMITED' | 'UNKNOWN'
export type LinkSource = 'element' | 'comment' | 'address' | 'page-data' | 'none'

export interface CollectedPost {
  /** 'post:<urn>', 'job:<id>', 'text:<hash>' or 'page:<url>'. */
  key: string
  kind: PostKind
  url: string | null
  linkSource: LinkSource
  text: string
  cutOff: boolean
  author: string | null
  title: string | null
  company: string | null
  location: string | null
  audience: Audience
  collectedAt: number
  /** The website it was seen on, for a post without a link. Set by the background. */
  seenOn?: string
}

export interface ScanStats {
  seen: number
  hiring: number
  jobs: number
  cutOff: number
  links: Record<LinkSource, number>
  audience: Record<Audience, number>
  /** Lengths of a post's text before and after the person opened "see more". At most 20. */
  grew: { before: number; after: number }[]
}

export function emptyStats(): ScanStats {
  return {
    seen: 0,
    hiring: 0,
    jobs: 0,
    cutOff: 0,
    links: { element: 0, comment: 0, address: 0, 'page-data': 0, none: 0 },
    audience: { PUBLIC: 0, LIMITED: 0, UNKNOWN: 0 },
    grew: [],
  }
}
