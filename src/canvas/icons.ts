import { icons } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

/** PascalCase → kebab-case, e.g. 'ArrowRight' → 'arrow-right', 'Trash2' → 'trash-2'. */
function toKebab(s: string): string {
  return s
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2')
    .replace(/([a-zA-Z])(\d)/g, '$1-$2')
    .toLowerCase()
}

/** Old stored names kept rendering after the move to canonical lucide names. */
const ALIASES: Record<string, string> = {
  trash: 'trash-2',
  cart: 'shopping-cart',
}

/** Full lucide set, keyed by the kebab-case name stored on WFElement.icon. */
export const ICON_MAP: Record<string, LucideIcon> = {}
for (const [pascal, comp] of Object.entries(icons)) {
  ICON_MAP[toKebab(pascal)] = comp
}
for (const [alias, target] of Object.entries(ALIASES)) {
  if (ICON_MAP[target]) ICON_MAP[alias] = ICON_MAP[target]
}

/** All searchable names (aliases excluded so results don't show duplicates). */
export const ICON_NAMES = Object.keys(ICON_MAP)
  .filter((n) => !(n in ALIASES))
  .sort()

/** Shown when the search box is empty — the common wireframing icons. */
export const POPULAR_ICONS = [
  'home',
  'search',
  'user',
  'users',
  'settings',
  'heart',
  'star',
  'bell',
  'mail',
  'phone',
  'calendar',
  'clock',
  'map-pin',
  'camera',
  'trash-2',
  'pencil',
  'plus',
  'check',
  'x',
  'arrow-right',
  'menu',
  'shopping-cart',
  'lock',
  'globe',
].filter((n) => n in ICON_MAP)

/** Substring search over all icon names; prefix matches rank first. */
export function searchIcons(query: string): string[] {
  const q = query.trim().toLowerCase()
  if (!q) return POPULAR_ICONS
  const starts: string[] = []
  const contains: string[] = []
  for (const name of ICON_NAMES) {
    if (name.startsWith(q)) starts.push(name)
    else if (name.includes(q)) contains.push(name)
  }
  return [...starts, ...contains]
}
