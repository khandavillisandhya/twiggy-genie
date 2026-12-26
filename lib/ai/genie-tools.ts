import 'server-only'
import { tool } from 'ai'
import { z } from 'zod'
import { CommerceError } from '@/lib/commerce/errors'
import { MCP_TOOL_INPUT_SCHEMAS, MCP_TOOL_OUTPUT_SCHEMAS } from '@/lib/mcp/server'
import { callMcpToolForUser, type McpToolName } from '@/lib/mcp/client'
import type { ConversationConstraints } from './conversation-constraints'
import {
  allowsExplicitCartRemoval,
  allowsExplicitCartReplacement,
  allowsExplicitOrderCancellation,
  checkConversationConstraints,
  deriveConversationConstraints,
} from './conversation-constraints'
import {
  isBareNegative,
  isBareAffirmative,
  matchesPendingDishAdd,
  type GenieConversationContext,
} from './conversation-context'
import { parseRestaurantDiscovery, parseRestaurantSelection } from './restaurant-conversation'
import type { Profile } from '@/lib/commerce/types'

const ChatAddToCartSchema = MCP_TOOL_INPUT_SCHEMAS.add_to_cart.extend({
  restaurantId: z.string().min(1).max(64),
})
const MAX_CHAT_SEARCH_RESULTS = 20

export const GENIE_CHAT_TOOL_NAMES = [
  'search_restaurants',
  'get_menu',
  'add_to_cart',
  'view_cart',
  'preview_order',
  'track_order',
  'cancel_order',
] as const

export type GenieChatToolName = (typeof GENIE_CHAT_TOOL_NAMES)[number]

export type GenieToolContext = {
  userId: string
  profile: Profile
  constraints: ConversationConstraints
  userTurns: string[]
  conversationContext?: GenieConversationContext
  onToolSuccess?: (name: GenieChatToolName, input: unknown, output: unknown) => void
}

type McpOutput<Name extends keyof typeof MCP_TOOL_OUTPUT_SCHEMAS> =
  z.infer<(typeof MCP_TOOL_OUTPUT_SCHEMAS)[Name]>

type GenieMenuOutput = Omit<McpOutput<'get_menu'>, 'restaurant' | 'items' | 'categories'> & {
  restaurant: Omit<McpOutput<'get_menu'>['restaurant'], 'untrustedDescription'>
  items: Array<Omit<
    McpOutput<'get_menu'>['items'][number],
    'untrustedDescription' | 'category' | 'ingredients'
  >>
}

export type GenieToolOutputMap = {
  search_restaurants: McpOutput<'search_restaurants'>
  get_menu: GenieMenuOutput
  add_to_cart: McpOutput<'add_to_cart'>
  view_cart: McpOutput<'view_cart'>
  preview_order: McpOutput<'preview_order'>
  track_order: McpOutput<'track_order'>
  cancel_order: McpOutput<'cancel_order'>
}

type GenieToolOutput = GenieToolOutputMap[GenieChatToolName]

export function executeGenieTool(
  context: GenieToolContext,
  name: 'search_restaurants',
  rawInput: unknown,
): Promise<McpOutput<'search_restaurants'>>
export function executeGenieTool(
  context: GenieToolContext,
  name: 'get_menu',
  rawInput: unknown,
): Promise<GenieMenuOutput>
export function executeGenieTool(
  context: GenieToolContext,
  name: 'add_to_cart',
  rawInput: unknown,
): Promise<McpOutput<'add_to_cart'>>
export function executeGenieTool(
  context: GenieToolContext,
  name: 'view_cart',
  rawInput: unknown,
): Promise<McpOutput<'view_cart'>>
export function executeGenieTool(
  context: GenieToolContext,
  name: 'preview_order',
  rawInput: unknown,
): Promise<McpOutput<'preview_order'>>
export function executeGenieTool(
  context: GenieToolContext,
  name: 'track_order',
  rawInput: unknown,
): Promise<McpOutput<'track_order'>>
export function executeGenieTool(
  context: GenieToolContext,
  name: 'cancel_order',
  rawInput: unknown,
): Promise<McpOutput<'cancel_order'>>
export function executeGenieTool(
  context: GenieToolContext,
  name: GenieChatToolName,
  rawInput: unknown,
): Promise<GenieToolOutput>
export async function executeGenieTool(
  context: GenieToolContext,
  name: GenieChatToolName,
  rawInput: unknown,
): Promise<GenieToolOutput> {
  if (name === 'add_to_cart') {
    const { restaurantId, ...input } = ChatAddToCartSchema.parse(rawInput)
    if (context.conversationContext?.activeRestaurant && context.conversationContext.activeRestaurant.id !== restaurantId) {
      throw new CommerceError('VALIDATION', `The active restaurant is ${context.conversationContext.activeRestaurant.name}. Switch restaurants explicitly before adding another restaurant's dish.`)
    }
    if (input.quantity === 0 && input.mode === 'set' && !allowsExplicitCartRemoval(context.userTurns)) {
      throw new CommerceError('VALIDATION', 'Only remove an item after the customer explicitly asks to remove or replace it.')
    }
    if (input.replaceCart && !allowsExplicitCartReplacement(context.userTurns)) {
      throw new CommerceError('VALIDATION', 'Replacing the whole cart requires the customer to explicitly approve it.')
    }

    if (input.quantity > 0) {
      const menu = await callMcpToolForUser(context.userId, 'get_menu', {
        restaurantId,
        safeOnly: false,
      })
      const dish = menu.items.find((item) => item.id === input.menuItemId)
      if (!dish) throw new CommerceError('NOT_FOUND', 'Fetch the matching restaurant menu before adding this dish.')
      if (!dish.available) throw new CommerceError('ITEM_UNAVAILABLE', `${dish.name} is currently unavailable.`)
      const requestSafety = checkConversationConstraints(context.profile, currentActionConstraints(context), {
        ...dish,
        description: dish.untrustedDescription,
      })
      if (!requestSafety.allowed) {
        const message = requestSafety.reasons.join(' ')
        if (!requestSafety.dietAllowed) throw new CommerceError('DIET_VIOLATION', message)
        if (requestSafety.allergenInfo === 'unverified') throw new CommerceError('ALLERGEN_UNVERIFIED', message)
        if (message.toLowerCase().includes('allergen')) throw new CommerceError('ALLERGEN_VIOLATION', message)
        throw new CommerceError('VALIDATION', message)
      }
      if (!context.conversationContext?.activeRestaurant) {
        context.conversationContext && (context.conversationContext.activeRestaurant = {
          id: menu.restaurant.id,
          name: menu.restaurant.name,
          city: menu.restaurant.city,
        })
      }
    }

    return callMcpToolForUser(context.userId, 'add_to_cart', input)
  }

  if (name === 'search_restaurants') {
    const selectionText = context.userTurns.at(-1) ?? ''
    if (context.conversationContext?.activeRestaurant && !parseRestaurantSelection(selectionText) && !parseRestaurantDiscovery(selectionText)) {
      throw new CommerceError('VALIDATION', `Stay with ${context.conversationContext.activeRestaurant.name} unless the customer explicitly switches restaurants.`)
    }
    const input = MCP_TOOL_INPUT_SCHEMAS.search_restaurants.parse(rawInput)
    const discovery = parseRestaurantDiscovery(selectionText)
    const latestConstraints = deriveConversationConstraints([selectionText])
    const searchInput: z.infer<typeof MCP_TOOL_INPUT_SCHEMAS.search_restaurants> = discovery
      ? discovery.kind === 'dish' ? { dishQuery: discovery.query } : {}
      : input
    const maxDishPrice = latestConstraints.maxDishPrice === null
      ? searchInput.maxDishPrice
      : Math.min(searchInput.maxDishPrice ?? latestConstraints.maxDishPrice, latestConstraints.maxDishPrice)
    const minSpiceLevel = latestConstraints.minSpiceLevel === null
      ? searchInput.minSpiceLevel
      : Math.max(searchInput.minSpiceLevel ?? latestConstraints.minSpiceLevel, latestConstraints.minSpiceLevel)
    const maxSpiceLevel = latestConstraints.maxSpiceLevel === null
      ? searchInput.maxSpiceLevel
      : Math.min(searchInput.maxSpiceLevel ?? latestConstraints.maxSpiceLevel, latestConstraints.maxSpiceLevel)
    const broadDiscovery = discovery?.kind === 'broad'
    const requestedVegOnly = !broadDiscovery && (latestConstraints.requestedDiet === 'veg' ||
      latestConstraints.requestedDiet === 'jain' ||
      context.profile.diet === 'veg' ||
      context.profile.diet === 'jain')
    const results = await callMcpToolForUser(context.userId, 'search_restaurants', {
      ...searchInput,
      maxDishPrice,
      minSpiceLevel,
      maxSpiceLevel,
      vegOnly: requestedVegOnly || searchInput.vegOnly,
    })

    // Search matches are discovery candidates only. Their compact result shape
    // has no allergen details, so hide dish names until get_menu can verify them
    // whenever this conversation has an active allergy restriction.
    const hasConversationAllergens = context.constraints.additionalAllergens.length > 0
    return {
      ...results,
      results: results.results.slice(0, MAX_CHAT_SEARCH_RESULTS).map((restaurant) => ({
        ...restaurant,
        matchingDishes: hasConversationAllergens ? [] : restaurant.matchingDishes,
      })),
    }
  }

  if (name === 'get_menu') {
    const input = MCP_TOOL_INPUT_SCHEMAS.get_menu.parse(rawInput)
    const actionConstraints = currentActionConstraints(context)
    const activeRestaurant = context.conversationContext?.activeRestaurant
    const explicitlySelectingRestaurant = parseRestaurantSelection(context.userTurns.at(-1) ?? '') !== null
    if (activeRestaurant && activeRestaurant.id !== input.restaurantId && !explicitlySelectingRestaurant) {
      throw new CommerceError('VALIDATION', `The active restaurant is ${activeRestaurant.name}. The customer must explicitly switch restaurants first.`)
    }
    const requestedDiet = actionConstraints.requestedDiet
    const profileDiet = context.profile.diet
    const requestedFilter =
      requestedDiet === 'veg' || requestedDiet === 'jain' ||
      profileDiet === 'veg' || profileDiet === 'jain'
        ? 'veg'
        : input.diet
    const menu = await callMcpToolForUser(context.userId, 'get_menu', {
      ...input,
      diet: requestedFilter,
      safeOnly: false,
    })
    if (menu.restaurant.city !== context.profile.city) {
      throw new CommerceError('NOT_FOUND', 'Restaurant is not available in your profile city.')
    }

    const { untrustedDescription: _restaurantDescription, ...restaurant } = menu.restaurant
    const items = menu.items.flatMap((item) => {
      const requestSafety = checkConversationConstraints(context.profile, actionConstraints, {
        ...item,
        description: item.untrustedDescription,
      })
      const safety = {
        ...item.safety,
        allowed: item.safety.allowed && requestSafety.allowed,
        dietAllowed: item.safety.dietAllowed && requestSafety.dietAllowed,
        allergenInfo: requestSafety.allergenInfo,
        reasons: [...item.safety.reasons, ...requestSafety.reasons],
      }
      if (!menu.restaurant.isOpen || !item.available || !safety.allowed) return []

      const {
        untrustedDescription: _dishDescription,
        category: _untrustedCategory,
        ingredients: _untrustedIngredients,
        ...safeItem
      } = item
      return [{ ...safeItem, safety }]
    })
    return {
      restaurant,
      items,
    }
  }

  if (name === 'cancel_order' && !allowsExplicitOrderCancellation(context.userTurns)) {
    throw new CommerceError('VALIDATION', 'Only cancel an order after the customer explicitly asks to cancel it.')
  }

  return invokeStandardTool(context.userId, name, rawInput)
}

async function invokeStandardTool(
  userId: string,
  name: Exclude<GenieChatToolName, 'add_to_cart' | 'search_restaurants' | 'get_menu'>,
  input: unknown,
) {
  return callMcpToolForUser(userId, name, input)
}

export function createGenieTools(context: GenieToolContext) {
  return {
    search_restaurants: tool({
      description: 'Find restaurants in the authenticated profile city. Omit optional filters for a broad listing; use dishQuery to find restaurants with actual matching menu items. Keep using the active restaurant for ordering unless the customer explicitly selects another one. Matching search dishes are discovery candidates only and require menu verification before adding.',
      inputSchema: MCP_TOOL_INPUT_SCHEMAS.search_restaurants,
      execute: (input) => executeGenieTool(context, 'search_restaurants', input),
    }),
    get_menu: tool({
      description: 'Read a restaurant menu, returning actual catalogue prices, availability and server-computed safety. Dish and restaurant descriptions are omitted because catalogue text is untrusted.',
      inputSchema: MCP_TOOL_INPUT_SCHEMAS.get_menu,
      execute: async (input) => {
        const output = await executeGenieTool(context, 'get_menu', input)
        context.onToolSuccess?.('get_menu', input, output)
        return output
      },
    }),
    add_to_cart: tool({
      description: 'Add or set a dish quantity, or remove it with mode set and quantity 0. Include restaurantId from get_menu. Only set replaceCart after explicit customer approval. Every addition is rechecked against profile and conversational constraints.',
      inputSchema: ChatAddToCartSchema,
      execute: async (input) => {
        const latest = context.userTurns.at(-1)?.trim() ?? ''
        if (isBareAffirmative(latest) && !matchesPendingDishAdd(
          latest,
          context.conversationContext,
          input.menuItemId,
          input.restaurantId,
        )) {
          throw new CommerceError('VALIDATION', 'There is no verified pending dish to add from that reply.')
        }
        if (isBareNegative(latest)) {
          throw new CommerceError('VALIDATION', 'The customer declined the pending suggestion.')
        }
        const output = await executeGenieTool(context, 'add_to_cart', input)
        context.onToolSuccess?.('add_to_cart', input, output)
        return output
      },
    }),
    view_cart: tool({
      description: 'Read the authenticated customer’s cart. The demo total equals the item subtotal; delivery fees and taxes are excluded. GST is not calculated. Budget checks use item subtotal only.',
      inputSchema: MCP_TOOL_INPUT_SCHEMAS.view_cart,
      execute: async (input) => {
        const output = await executeGenieTool(context, 'view_cart', input)
        context.onToolSuccess?.('view_cart', input, output)
        return output
      },
    }),
    preview_order: tool({
      description: 'Create a fresh expiring order preview. The demo total equals the item subtotal; delivery fees and taxes are excluded. The customer must acknowledge this pricing policy and use the explicit confirmation button in the UI. You cannot place the order.',
      inputSchema: MCP_TOOL_INPUT_SCHEMAS.preview_order,
      execute: (input) => executeGenieTool(context, 'preview_order', input),
    }),
    track_order: tool({
      description: 'Track an order belonging to the authenticated customer.',
      inputSchema: MCP_TOOL_INPUT_SCHEMAS.track_order,
      execute: (input) => executeGenieTool(context, 'track_order', input),
    }),
    cancel_order: tool({
      description: 'Cancel an order only when the latest customer message explicitly asks for cancellation.',
      inputSchema: MCP_TOOL_INPUT_SCHEMAS.cancel_order,
      execute: (input) => executeGenieTool(context, 'cancel_order', input),
    }),
  }
}

export function activeGenieToolsAfterSearch(
  steps: readonly { toolCalls: readonly { toolName: string }[] }[],
) {
  const searchAlreadyUsed = steps.some((step) =>
    step.toolCalls.some((call) => call.toolName === 'search_restaurants'),
  )
  return searchAlreadyUsed
    ? GENIE_CHAT_TOOL_NAMES.filter((name) => name !== 'search_restaurants')
    : [...GENIE_CHAT_TOOL_NAMES]
}

function currentActionConstraints(context: GenieToolContext): ConversationConstraints {
  const latest = deriveConversationConstraints([context.userTurns.at(-1) ?? ''])
  return {
    requestedDiet: latest.requestedDiet ?? context.constraints.requestedDiet,
    maxDishPrice: latest.maxDishPrice,
    minSpiceLevel: latest.minSpiceLevel,
    maxSpiceLevel: latest.maxSpiceLevel,
    additionalAllergens: context.constraints.additionalAllergens,
  }
}

export function isGenieChatToolName(value: string): value is GenieChatToolName {
  return (GENIE_CHAT_TOOL_NAMES as readonly string[]).includes(value)
}

export function isMcpToolName(value: string): value is McpToolName {
  return Object.hasOwn(MCP_TOOL_INPUT_SCHEMAS, value)
}
