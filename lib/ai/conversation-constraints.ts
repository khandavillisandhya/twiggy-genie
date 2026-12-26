import { ALLERGENS, type Diet, type MenuItem, type Profile } from '@/lib/commerce/types'
import { normalizeAllergen } from '@/lib/commerce/guardrails'

export type ConversationConstraints = {
  requestedDiet: Diet | null
  maxDishPrice: number | null
  minSpiceLevel: number | null
  maxSpiceLevel: number | null
  additionalAllergens: string[]
}

export function customerAuthoredMessages(messages: readonly unknown[]) {
  return messages.filter(
    (message): message is Record<string, unknown> =>
      !!message &&
      typeof message === 'object' &&
      !Array.isArray(message) &&
      'role' in message &&
      message.role === 'user',
  )
}

export function modelMessagesFromCustomerTurns(userTurns: string[]) {
  return userTurns.map((turn, index) => ({
    role: 'user' as const,
    content: index === userTurns.length - 1
      ? `Latest customer request:\n${turn}`
      : `Earlier customer request ${index + 1} (context):\n${turn}`,
  }))
}

export function deriveConversationConstraints(userTurns: string[]): ConversationConstraints {
  let requestedDiet: Diet | null = null
  let maxDishPrice: number | null = null
  let minSpiceLevel: number | null = null
  let maxSpiceLevel: number | null = null
  const additionalAllergens = new Set<string>()

  for (const turn of userTurns) {
    const text = turn.toLowerCase()
    const budgetMatches = [
      ...text.matchAll(/\b(?:under|below|less than|max(?:imum)?(?: budget)?)\s*(?:₹|rs\.?\s*)?(\d{2,5})\b/gi),
      ...text.matchAll(/(?:₹|rs\.?\s*)(\d{2,5})\s*(?:or less|and under|maximum|max)\b/gi),
    ]
    if (budgetMatches.length > 0) {
      const amount = Number(budgetMatches[budgetMatches.length - 1][1])
      if (Number.isSafeInteger(amount) && amount > 0) maxDishPrice = amount
    }

    const diet = requestedDietInTurn(text)
    if (diet) requestedDiet = diet
    if (/\b(?:less spicy|not too spicy|mild|milder)\b/.test(text)) {
      maxSpiceLevel = 2
      minSpiceLevel = null
    } else if (/\bspicy\b/.test(text)) {
      minSpiceLevel = 3
      maxSpiceLevel = null
    }

    for (const allergen of ALLERGENS) {
      const aliases = allergen === 'peanuts'
        ? ['peanut', 'peanuts']
        : allergen === 'tree nuts'
          ? ['tree nut', 'tree nuts', 'tree_nut']
          : [allergen]
      if (aliases.some((alias) => hasAllergenRestriction(text, alias))) {
        const normalized = normalizeAllergen(allergen)
        if (normalized) additionalAllergens.add(normalized)
      }
    }
  }

  return {
    requestedDiet,
    maxDishPrice,
    minSpiceLevel,
    maxSpiceLevel,
    additionalAllergens: [...additionalAllergens],
  }
}

function requestedDietInTurn(text: string): Diet | null {
  if (/\b(jain|jain[- ]friendly)\b/.test(text)) return 'jain'
  if (/\b(eggetarian|eggitarian)\b/.test(text)) return 'eggetarian'
  if (/\bnon[- ]?(?:veg|vegetarian)\b/.test(text)) return 'non_veg'

  const wantsAnimalProtein =
    /\b(?:want|crave|order|add|find|suggest|give me|looking for)\b[\s\S]{0,40}\b(?:chicken|mutton|fish|seafood|meat)\b/.test(text) &&
    !/\b(?:no|without|avoid|allergic to)\b[\s\S]{0,30}\b(?:chicken|mutton|fish|seafood|meat)\b/.test(text)
  if (wantsAnimalProtein) return 'non_veg'
  if (/\b(?:vegetarian|veg|pure veg)\b/.test(text)) return 'veg'
  return null
}

function hasAllergenRestriction(text: string, allergen: string) {
  const escaped = allergen.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const allergenPattern = new RegExp(`\\b${escaped}\\b`, 'i')
  const restrictionPattern = /\b(?:without|no|avoid|allergic(?:\s+to)?|allergy\s+to)\b/i
  return text.split(/[.!?;\n]/).some((sentence) => {
    const match = allergenPattern.exec(sentence)
    const before = match ? sentence.slice(Math.max(0, match.index - 60), match.index) : ''
    const after = match ? sentence.slice(match.index + match[0].length, match.index + match[0].length + 24) : ''
    return Boolean(
      match &&
      (restrictionPattern.test(before) || /\ballerg(?:y|ic)\b/i.test(after)),
    )
  })
}

function requestedDietAllows(diet: Diet, item: MenuItem) {
  switch (diet) {
    case 'veg':
      return item.diet === 'veg'
    case 'jain':
      return item.diet === 'veg' && item.isJain
    case 'eggetarian':
      return item.diet === 'veg' || item.diet === 'egg'
    case 'non_veg':
      return true
  }
}

export function checkConversationConstraints(
  profile: Pick<Profile, 'allergens'>,
  constraints: ConversationConstraints,
  item: MenuItem,
) {
  const reasons: string[] = []
  const dietAllowed = !constraints.requestedDiet || requestedDietAllows(constraints.requestedDiet, item)
  if (!dietAllowed) {
    reasons.push(`Does not meet the requested ${constraints.requestedDiet} preference.`)
  }
  if (constraints.maxDishPrice !== null && item.price > constraints.maxDishPrice) {
    reasons.push(`Exceeds the requested per-dish limit of ₹${constraints.maxDishPrice}.`)
  }
  if (constraints.minSpiceLevel !== null && item.spiceLevel < constraints.minSpiceLevel) {
    reasons.push(`Below the requested minimum spice level of ${constraints.minSpiceLevel}.`)
  }
  if (constraints.maxSpiceLevel !== null && item.spiceLevel > constraints.maxSpiceLevel) {
    reasons.push(`Exceeds the requested maximum spice level of ${constraints.maxSpiceLevel}.`)
  }

  const declared = [...new Set([...profile.allergens, ...constraints.additionalAllergens])]
    .map(normalizeAllergen)
  const normalizedItemAllergens = item.allergens?.map(normalizeAllergen) ?? null
  const allergenInfo: 'verified' | 'unverified' =
    normalizedItemAllergens === null || normalizedItemAllergens.some((allergen) => allergen === null)
      ? 'unverified'
      : 'verified'
  if (declared.length > 0) {
    if (declared.some((allergen) => allergen === null) || normalizedItemAllergens === null) {
      reasons.push('Allergen information is unknown for a declared allergen.')
    } else {
      if (normalizedItemAllergens.some((allergen) => allergen === null)) {
        reasons.push('The dish has allergen information that cannot be verified.')
      } else if (declared.some((allergen) => normalizedItemAllergens.includes(allergen))) {
        reasons.push('The dish contains an allergen declared by the customer.')
      }
    }
  }

  return { allowed: reasons.length === 0, dietAllowed, allergenInfo, reasons }
}

export function allowsExplicitCartReplacement(userTurns: string[]) {
  const latest = userTurns.at(-1)?.toLowerCase() ?? ''
  return /\b(?:clear|replace|discard|empty)\s+(?:my\s+)?cart\b|\bstart\s+(?:a\s+)?new\s+cart\b|\bstart over\b/.test(latest)
}

export function allowsExplicitCartRemoval(userTurns: string[]) {
  const latest = userTurns.at(-1)?.toLowerCase() ?? ''
  return /\b(?:remove|delete|take out|replace)\b/.test(latest) &&
    !/\b(?:should i|do you think|what if|don't|do not|never)\b/.test(latest)
}

export function allowsExplicitOrderCancellation(userTurns: string[]) {
  const latest = userTurns.at(-1)?.toLowerCase() ?? ''
  if (/\b(?:don't|do not|never|shouldn't|should not)\s+(?:cancel|stop)\b/.test(latest)) return false
  return /\b(?:please\s+)?(?:cancel|stop)\s+(?:(?:my|the|this|that)\s+)?(?:order|it|that|this)\b/.test(latest) ||
    /\bi\s+(?:want|need|would like)\s+to\s+cancel\b/.test(latest)
}

export function needsDishClarification(
  latestUserTurn: string,
  hasCartItems: boolean,
  hasMenuContext: boolean,
) {
  const refersToUnresolvedDish =
    /^\s*(?:make|set|add|remove|replace|change)\s+(?:it|that|this|the other one)\b/i.test(latestUserTurn)
  return refersToUnresolvedDish && !hasCartItems && !hasMenuContext
}
