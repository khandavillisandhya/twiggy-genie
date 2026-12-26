export type RestaurantOption = { id: string; name: string; city: string; area?: string | null }
export type DishOption = { id: string; name: string; price: number }
export type DishAction = 'show' | 'add' | 'remove' | 'set'

export type RestaurantDiscovery =
  | { kind: 'broad'; query?: undefined }
  | { kind: 'filtered'; query?: undefined }
  | { kind: 'dish'; query: string }

export function parseRestaurantDiscovery(text: string): RestaurantDiscovery | null {
  const value = text.trim().replace(/[.!?]+$/g, '')
  if (/^(?:what|which) restaurants (?:are there|are available|can i order from)|^(?:show|list|suggest|recommend|find) (?:me )?(?:some )?(?:the )?(?:nearby )?restaurants(?: nearby| in my (?:selected )?city| in [a-z ]+)?$|^(?:show|list|suggest|recommend|find) (?:me )?(?:the )?best restaurants(?: nearby| in my (?:selected )?city| in [a-z ]+)?$/i.test(value)) {
    return { kind: 'broad' }
  }
  if (/^(?:something|somewhere)\b[\s\S]*\b(?:spicy|veg|vegetarian|jain|under|below|less than|₹|rs\.?\s*\d)/i.test(value) ||
    /^(?:find|show|list|suggest|recommend) (?:me )?(?:some )?(?:vegetarian|veg|jain) restaurants(?: in [a-z ]+)?$/i.test(value)) {
    return { kind: 'filtered' }
  }
  const dishPatterns = [
    /^(?:show|find|list|recommend) (?:me )?restaurants serving\s+(.+)$/i,
    /^(?:find|show|list|suggest|recommend) (?:me )?(?:the )?(?:best )?(.+?)\s+(?:restaurants serving|restaurants with|places serving)$/i,
    /^(?:find|show|list|suggest|recommend) (?:me )?(?:the )?(?:best )?(.+?)\s+(?:at restaurants|near me)$/i,
    /^(?:which restaurants have|what restaurants have|restaurants serving|places serving)\s+(.+)$/i,
    /^(?:find|show) (?:me )?(?:the )?best\s+(.+)$/i,
    /^best\s+(.+)$/i,
  ]
  for (const pattern of dishPatterns) {
    const match = value.match(pattern)
    const query = match?.[1]?.trim()
    if (query && !/^(?:restaurants|food|places)$/i.test(query)) return { kind: 'dish', query }
  }
  return null
}

export function parseRestaurantSelection(text: string): string | null {
  const value = text.trim().replace(/[.!?]+$/g, '')
  if (parseRestaurantDiscovery(value)) return null
  const patterns = [
    /^(?:please\s+)?(?:show|open|view)\s+(?:me\s+)?(?:the\s+)?(?:(?:full|complete)\s+)?menu\s+(?:of|for|from)\s+(.+)$/i,
    /^(?:please\s+)?(?:open|show|view)\s+(.+?)\s+menu$/i,
    /^i\s+want\s+to\s+see\s+(?:the\s+)?(?:(?:full|complete)\s+)?menu\s+(?:of|for|from)\s+(.+)$/i,
    /^i\s+want\s+to\s+see\s+(.+?)[’']s\s+menu$/i,
    /^(?:let['’]?s)\s+order\s+from\s+(.+)$/i,
    /^(?:can\s+you\s+|please\s+)?(?:show|open|view)\s+(?:me\s+)?(?:the\s+)?(.+?)(?:\s+menu)?$/i,
    /^(?:switch|change)\s+(?:the\s+)?restaurant\s+to\s+(.+)$/i,
    /^(?:switch\s+to|go\s+to|select|choose|order\s+from)\s+(.+)$/i,
    /^(?:menu\s+(?:of|for)|show\s+(?:me\s+)?(?:the\s+)?menu\s+(?:of|for))\s+(.+)$/i,
    /^(?:show\s+(?:me\s+)?|open\s+|view\s+)(.+?)(?:\s+menu)?$/i,
  ]
  for (const pattern of patterns) {
    const match = value.match(pattern)
    const query = match?.[1]?.trim()
    if (query && !/^(?:my\s+cart|the\s+cart|my\s+orders?|menu|restaurants?)$/i.test(query)) return query
  }
  return null
}

export function parseDishIntent(text: string): { action: DishAction; query: string; quantity: number; price: number | null } | null {
  const value = text.trim().replace(/[.!?]+$/g, '')
  if (/^(?:what else|what|which|show|see|browse|display).*(?:available|menu|dishes|options)|^show\s+(?:me\s+)?menu$/i.test(value)) {
    return { action: 'show', query: '', quantity: 0, price: null }
  }

  const action = /^(?:please\s+)?(?:remove|delete|take\s+out)\b/i.test(value)
    ? 'remove'
    : /^(?:please\s+)?(?:increase|decrease|set|make|change)\b/i.test(value)
      ? 'set'
      : /^(?:please\s+)?(?:add|order|get|put|i(?:'d|\s+would)\s+like|can\s+i\s+have)\b/i.test(value)
        ? 'add'
        : null
  if (!action) return null

  const price = readPrice(value)
  const quantity = readQuantity(value, action)
  const query = value
    .replace(/₹\s*[\d,]+/g, ' ')
    .replace(/\b(?:please|remove|delete|take|out|add|order|get|put|i|would|like|can|have|increase|decrease|set|make|change|the|to|quantity|qty|cart|my|one|two|three|four|five|six|seven|eight|nine|ten|\d+)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return { action, query, quantity, price }
}

export function parseDishChoice(text: string) {
  const value = text.trim().replace(/[.!?]+$/g, '')
  const price = readPrice(value)
  const query = value
    .replace(/₹\s*[\d,]+/g, ' ')
    .replace(/\b(?:the|option|one|please|i|want|choose|pick|take|go|with|show|what|else|is|available|menu|my|cart)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return { price, query }
}

export function chooseRestaurant(query: string, options: readonly RestaurantOption[]) {
  const wanted = normalize(query)
  const exact = options.filter((item) => normalize(item.name) === wanted)
  if (exact.length === 1) return { selected: exact[0], choices: exact }
  const matches = exact.length ? exact : options.filter((item) => {
    const name = normalize(item.name)
    return name.includes(wanted) || wanted.includes(name)
  })
  return { selected: matches.length === 1 ? matches[0] : null, choices: matches }
}

export function matchDishOptions(query: string, options: readonly DishOption[], price: number | null = null) {
  const wanted = normalize(query)
  const words = wanted.split(' ').filter(Boolean)
  return options.filter((item) => {
    if (price !== null && item.price !== price) return false
    const name = normalize(item.name)
    return words.length === 0 || words.every((word) => name.includes(word))
  })
}

function readPrice(text: string) {
  const value = text.match(/₹\s*([\d,]+)/)?.[1]
  if (!value) return null
  const amount = Number(value.replaceAll(',', ''))
  return Number.isSafeInteger(amount) ? amount : null
}

function readQuantity(text: string, action: DishAction) {
  const words: Record<string, number> = {
    one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  }
  const values = [...text.matchAll(/\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b/gi)]
    .map((match) => words[match[1].toLowerCase()] ?? Number(match[1]))
    .filter((value) => Number.isInteger(value) && value >= 0 && value <= 20)
  if (action === 'set') return values.at(-1) ?? 1
  return values[0] ?? 1
}

function normalize(value: string) {
  return value.toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ')
}
