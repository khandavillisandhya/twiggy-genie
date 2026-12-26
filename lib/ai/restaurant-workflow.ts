import type { GenieConversationContext } from './conversation-context'
import {
  chooseRestaurant,
  matchDishOptions,
  parseDishChoice,
  parseDishIntent,
  parseRestaurantDiscovery,
  parseRestaurantSelection,
} from './restaurant-conversation'

type MenuOutput = {
  restaurant: { id: string; name: string; city: string }
  items: Array<{
    id: string
    name: string
    price: number
    diet: string
    isJain: boolean
    spiceLevel: number
    prepMinutes: number | null
    rating: number | null
  }>
}
type CartOutput = {
  restaurant: { id: string } | null
  items: Array<{ menuItemId: string; quantity: number }>
}
export type RestaurantFocusedTool = 'search_restaurants' | 'get_menu' | 'view_cart' | 'add_to_cart'
export type RestaurantFocusedToolRunner = (name: RestaurantFocusedTool, input: Record<string, unknown>) => Promise<unknown>

export async function handleRestaurantFocusedTurn(
  text: string,
  city: string,
  context: GenieConversationContext,
  run: RestaurantFocusedToolRunner,
  selectedRestaurantId?: string,
): Promise<string | null> {
  const discovery = selectedRestaurantId ? null : parseRestaurantDiscovery(text)
  if (discovery) {
    const search = await run('search_restaurants', discovery.kind === 'dish'
      ? { dishQuery: discovery.query }
      : {}) as {
      city: string
      results: Array<{
        id: string
        name: string
        city: string
        cuisines: string[]
        rating: number
        isOpen: boolean
        priceBand: number | null
        matchingDishes: Array<{ name: string; price: number }>
      }>
    }
    const results = search.results
    if (discovery.kind === 'dish' && results.length === 0) {
      return `I couldn't find ${discovery.query} on available menus in ${search.city}. I can show you other restaurants or dishes if you'd like.`
    }
    if (results.length === 0) return `I couldn't find restaurants in ${search.city} right now.`
    const heading = discovery.kind === 'dish'
      ? `Restaurants serving ${discovery.query} in ${search.city}:`
      : discovery.kind === 'filtered'
        ? `Restaurants matching your preferences in ${search.city}:`
        : `Restaurants in ${search.city}:`
    const lines = results.map((restaurant) => {
      const details = [
        restaurant.cuisines.join(', '),
        `${restaurant.rating.toFixed(1)} rating`,
        restaurant.isOpen ? 'Open' : 'Closed',
        restaurant.priceBand === null ? null : `price band ${restaurant.priceBand}`,
      ].filter(Boolean)
      const dishes = discovery.kind !== 'broad' && restaurant.matchingDishes.length
        ? ` — ${restaurant.matchingDishes.map((dish) => `${dish.name} ₹${dish.price}`).join(', ')}`
        : ''
      return `- ${restaurant.name} (${details.join(' · ')})${dishes}`
    })
    return `${heading}\n${lines.join('\n')}\nSay “show [restaurant name]” to see its menu.`
  }

  const restaurantQuery = selectedRestaurantId ? null : parseRestaurantSelection(text)
  if (restaurantQuery || selectedRestaurantId) {
    let restaurantId = selectedRestaurantId
    let choices: Array<{ name: string; area?: string | null }> = []
    if (!restaurantId && restaurantQuery) {
      const search = await run('search_restaurants', { query: restaurantQuery }) as {
        results: Array<{ id: string; name: string; city: string; area?: string | null }>
      }
      const match = chooseRestaurant(restaurantQuery, search.results)
      restaurantId = match.selected?.id
      choices = match.choices
    }
    if (!restaurantId) {
      const choiceText = choices.map((item) => `${item.name}${item.area ? `, ${item.area}` : ''}`).join('; ')
      return choiceText
        ? `Which restaurant did you mean? ${choiceText}`
        : `I couldn't find ${restaurantQuery} in ${city}. Which restaurant should I check?`
    }
    const menu = await run('get_menu', { restaurantId }) as MenuOutput
    if (menu.restaurant.id !== restaurantId || menu.restaurant.city !== city) {
      return `I couldn't open that restaurant in ${city}. Your current restaurant selection is unchanged.`
    }
    context.activeRestaurant = {
      id: menu.restaurant.id,
      name: menu.restaurant.name,
      city: menu.restaurant.city,
    }
    context.selectedDishId = null
    context.pendingAction = null
    context.pendingDishChoice = null
    return renderMenu(menu)
  }

  const intent = parseDishIntent(text)
  const pending = context.pendingDishChoice
  if (!intent && !pending) return null
  const pendingReply = pending ? parseDishChoice(text) : null
  if (pending && !intent && !pendingReply?.query && pendingReply?.price === null) {
    context.pendingDishChoice = null
    return null
  }
  const active = context.activeRestaurant
  if (!active) {
    context.pendingDishChoice = null
    return 'Which restaurant should I check? Tell me its name and I’ll show you the menu.'
  }

  const menu = await run('get_menu', { restaurantId: active.id }) as MenuOutput
  if (menu.restaurant.id !== active.id || menu.restaurant.city !== city) {
    clearContext(context)
    return 'That restaurant is no longer available in your profile city. Please select a restaurant again.'
  }
  context.activeRestaurant = {
    id: menu.restaurant.id,
    name: menu.restaurant.name,
    city: menu.restaurant.city,
  }
  if (intent?.action === 'show') {
    context.pendingDishChoice = null
    context.selectedDishId = null
    return renderMenu(menu)
  }

  const allItems = menu.items.map((item) => ({ id: item.id, name: item.name, price: item.price }))
  const choice = pendingReply
  const query = intent?.query || choice?.query || ''
  const price = intent?.price ?? choice?.price ?? null
  let candidates = pending ? allItems.filter((item) => pending.dishIds.includes(item.id)) : allItems
  let action = intent?.action ?? pending?.action ?? 'add'
  let quantity = intent?.quantity ?? pending?.quantity ?? 1
  if (pending && !intent) {
    action = pending.action
    quantity = pending.quantity
  }
  const cart = action === 'remove' || action === 'set' ? await run('view_cart', {}) as CartOutput : null
  if (cart && cart.restaurant?.id === active.id) {
    const inCart = new Set(cart.items.map((line) => line.menuItemId))
    candidates = candidates.filter((item) => inCart.has(item.id))
  }
  const matches = query || price !== null
    ? matchDishOptions(query, candidates, price)
    : context.selectedDishId
      ? candidates.filter((item) => item.id === context.selectedDishId)
      : []

  if (matches.length > 1) {
    context.pendingAction = null
    context.selectedDishId = null
    context.pendingDishChoice = { action, quantity, dishIds: matches.map((item) => item.id) }
    return `There are ${matches.length} options: ${matches.map((item) => `${item.name} ₹${item.price}`).join(', ')}. Which one would you like?`
  }
  if (matches.length === 0) {
    context.pendingDishChoice = null
    if (!query && price === null) return 'Which dish should I update?'
    return `That dish isn't available at ${menu.restaurant.name}.`
  }

  const item = matches[0]
  if (action === 'remove' || action === 'set') {
    const current = cart?.restaurant?.id === active.id
      ? cart.items.find((line) => line.menuItemId === item.id)
      : undefined
    if (!current) return `${item.name} isn't in your cart.`
    quantity = action === 'remove' ? Math.max(0, current.quantity - quantity) : quantity
  }
  const updatedCart = await run('add_to_cart', {
    restaurantId: active.id,
    menuItemId: item.id,
    quantity,
    mode: action === 'add' ? 'add' : 'set',
  }) as { items: Array<{ menuItemId: string; quantity: number }> }
  context.selectedDishId = item.id
  context.pendingAction = null
  context.pendingDishChoice = null
  const updatedQuantity = updatedCart.items.find((line) => line.menuItemId === item.id)?.quantity ?? 0
  return action === 'remove' && updatedQuantity === 0
    ? `Removed ${item.name}.`
    : action === 'remove'
      ? `Removed ${item.name}. ${updatedQuantity} left in your cart.`
      : action === 'set'
        ? `Set ${item.name} to ${updatedQuantity} in your cart.`
        : `Added ${quantity} ${item.name} to your cart.`
}

function clearContext(context: GenieConversationContext) {
  context.activeRestaurant = null
  context.selectedDishId = null
  context.pendingAction = null
  context.pendingDishChoice = null
}

function renderMenu(menu: MenuOutput) {
  if (menu.items.length === 0) return `There are no available dishes I can recommend from ${menu.restaurant.name} for your current profile.`
  const lines = menu.items.map((item) => {
    const attributes = [
      item.diet === 'veg' ? 'Vegetarian' : item.diet === 'egg' ? 'Contains egg' : 'Non-vegetarian',
      item.isJain ? 'Jain' : null,
      `spice ${item.spiceLevel}/5`,
      item.prepMinutes === null ? null : `${item.prepMinutes} min prep`,
      item.rating === null ? null : `rating ${item.rating.toFixed(1)}`,
    ].filter(Boolean)
    return `- ${item.name} — ₹${item.price} (${attributes.join(', ')})`
  })
  return `Here is the ${menu.restaurant.name} menu. These are the available dishes matching your profile:\n${lines.join('\n')}`
}
