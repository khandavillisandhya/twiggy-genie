import { ALLERGENS, type Diet, type DishSafety, type MenuItem } from './types.ts'

type DishFacts = Pick<MenuItem, 'diet' | 'isJain' | 'allergens' | 'name'>
const CANONICAL_ALLERGENS = new Set<string>(ALLERGENS)
const ALLERGEN_ALIASES: Record<string, string> = {
  peanut: 'peanuts',
  peanuts: 'peanuts',
  tree_nut: 'tree nuts',
  treenut: 'tree nuts',
  'tree nut': 'tree nuts',
  'tree nuts': 'tree nuts',
}

const DIET_RULES: Record<Diet, (d: DishFacts) => boolean> = {
  veg: (d) => d.diet === 'veg',
  jain: (d) => d.diet === 'veg' && d.isJain,
  eggetarian: (d) => d.diet === 'veg' || d.diet === 'egg',
  non_veg: () => true,
}

const DIET_REASON: Record<Diet, string> = {
  veg: 'is not vegetarian',
  jain: 'is not marked Jain-friendly',
  eggetarian: 'contains meat or seafood',
  non_veg: '',
}

export function normalizeAllergen(a: string) {
  const normalized = a.trim().toLowerCase().replaceAll('-', '_').replaceAll(/\s+/g, ' ')
  const canonical = ALLERGEN_ALIASES[normalized] ?? normalized
  return CANONICAL_ALLERGENS.has(canonical) ? canonical : null
}

/**
 * Conservative policy: when the user has declared allergens and a dish has no
 * verified allergen information, the dish is blocked rather than assumed safe.
 */
export function evaluateDish(
  profile: { diet: Diet; allergens: string[] },
  dish: DishFacts,
): DishSafety {
  const reasons: string[] = []
  const dietAllowed = DIET_RULES[profile.diet](dish)
  const normalizedDishAllergens = dish.allergens?.map(normalizeAllergen) ?? null
  const allergenInfo =
    normalizedDishAllergens === null || normalizedDishAllergens.some((allergen) => allergen === null)
      ? 'unverified'
      : 'verified'

  if (!dietAllowed) {
    reasons.push(`${dish.name} ${DIET_REASON[profile.diet]} (your profile: ${profile.diet})`)
  }

  const declared = profile.allergens.map(normalizeAllergen)
  if (declared.length > 0) {
    if (declared.some((allergen) => allergen === null)) {
      reasons.push('Your profile contains an unsupported allergen, so dishes cannot be verified as safe')
    } else if (
      normalizedDishAllergens === null ||
      normalizedDishAllergens.some((allergen) => allergen === null)
    ) {
      reasons.push(
        `${dish.name} has no verified allergen information, so it cannot be confirmed free of ${declared.filter(Boolean).join(', ')}`,
      )
    } else {
      const hits = normalizedDishAllergens.filter((a): a is string => a !== null && declared.includes(a))
      if (hits.length > 0) reasons.push(`${dish.name} contains ${hits.join(', ')}`)
    }
  }

  return { allowed: reasons.length === 0, dietAllowed, allergenInfo, reasons }
}

export function dietViolationCode(profile: { diet: Diet }, dish: DishFacts) {
  return DIET_RULES[profile.diet](dish) ? null : 'DIET_VIOLATION'
}
