import { useState } from 'react'
import type { StoredPost } from '../messages'
import { ROLE_NAMES, rolesOf } from './roles'
import { groupBySite } from './sites'

export interface FilterGroup {
  label: string
  options: { name: string; count: number; pressed: boolean }[]
  /** Nothing is chosen, so everything is shown. */
  all: boolean
  toggle: (name: string) => void
  clear: () => void
}

/** One row of buttons. Several can be chosen, and none means all. */
function useGroup(label: string, posts: readonly StoredPost[], names: readonly string[], namesOf: (post: StoredPost) => readonly string[]) {
  const [chosen, setChosen] = useState<readonly string[]>([])
  // A button goes when its last post is gone, so it cannot stay chosen.
  const active = names.filter((name) => chosen.includes(name))
  const matches = (post: StoredPost) => active.length === 0 || namesOf(post).some((name) => active.includes(name))
  const group = (others: (post: StoredPost) => boolean): FilterGroup => ({
    label,
    options: names.map((name) => ({
      name,
      count: posts.filter((post) => others(post) && namesOf(post).includes(name)).length,
      pressed: active.includes(name),
    })),
    all: active.length === 0,
    toggle: (name) => setChosen(active.includes(name) ? active.filter((item) => item !== name) : [...active, name]),
    clear: () => setChosen([]),
  })
  return { matches, group, isOn: active.length > 0 }
}

/** The website and role buttons, and the posts they leave. Each row counts what the other one lets through. */
export function useFilters(posts: readonly StoredPost[]) {
  const sites = groupBySite(posts)
  const site = useGroup('Website', posts, sites.names, (post) => [sites.buttonOf(post)])
  const present = new Set(posts.flatMap(rolesOf))
  const role = useGroup('Role', posts, ROLE_NAMES.filter((name) => present.has(name)), rolesOf)
  return {
    groups: [site.group(role.matches), role.group(site.matches)],
    filtered: site.isOn || role.isOn,
    shown: posts.filter((post) => site.matches(post) && role.matches(post)),
  }
}
