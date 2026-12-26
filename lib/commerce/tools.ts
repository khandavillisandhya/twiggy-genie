import 'server-only'
import { and, desc, eq, inArray } from 'drizzle-orm'
import { db } from '@/lib/db'
import { toolRuns } from '@/lib/db/schema'
import { CommerceError } from './errors'
import * as svc from './service'
import type { ToolRun } from './types'

export const TOOL_NAMES = [
  'search_restaurants',
  'get_menu',
  'add_to_cart',
  'view_cart',
  'preview_order',
  'place_order',
  'track_order',
  'cancel_order',
] as const
export type ToolName = (typeof TOOL_NAMES)[number]

export type ToolSource = 'web' | 'genie' | 'mcp'

type Ctx = { userId: string; source: ToolSource }

function maskId(id: string) {
  return id.length > 10 ? `${id.slice(0, 6)}…${id.slice(-3)}` : id
}

async function startRecord(ctx: Ctx, tool: ToolName, inputSummary: string) {
  try {
    const [row] = await db
      .insert(toolRuns)
      .values({ userId: ctx.userId, tool, source: ctx.source, inputSummary, status: 'running' })
      .returning({ id: toolRuns.id })
    return row?.id ?? null
  } catch (e) {
    console.error('[tool_runs] failed to record start', e)
    return null
  }
}

async function finishRecord(
  ctx: Ctx,
  id: number | null,
  tool: ToolName,
  inputSummary: string,
  started: number,
  outcome: { status: ToolRun['status']; resultSummary?: string; error?: string },
) {
  const values = {
    status: outcome.status,
    resultSummary: outcome.resultSummary ?? null,
    error: outcome.error ?? null,
    durationMs: Date.now() - started,
  }
  try {
    if (id !== null) {
      await db
        .update(toolRuns)
        .set(values)
        .where(and(eq(toolRuns.id, id), eq(toolRuns.userId, ctx.userId)))
    } else {
      await db.insert(toolRuns).values({ userId: ctx.userId, tool, source: ctx.source, inputSummary, ...values })
    }
  } catch (e) {
    console.error('[tool_runs] failed to record outcome', e)
  }
}

async function run<T>(
  ctx: Ctx,
  tool: ToolName,
  inputSummary: string,
  fn: () => Promise<T>,
  summarize: (r: T) => string,
  successStatus: ToolRun['status'] = 'completed',
): Promise<T> {
  const started = Date.now()
  const id = await startRecord(ctx, tool, inputSummary)
  try {
    const result = await fn()
    await finishRecord(ctx, id, tool, inputSummary, started, {
      status: successStatus,
      resultSummary: summarize(result),
    })
    return result
  } catch (e) {
    const message = e instanceof CommerceError ? `${e.code}: ${e.message}` : 'Unexpected server error'
    if (!(e instanceof CommerceError)) console.error(`[${tool}]`, e)
    await finishRecord(ctx, id, tool, inputSummary, started, { status: 'failed', error: message })
    throw e
  }
}

function describe(obj: Record<string, unknown>) {
  return (
    Object.entries(obj)
      .filter(([, v]) => v !== undefined && v !== '' && v !== false)
      .map(([k, v]) => `${k}=${typeof v === 'string' ? JSON.stringify(v) : v}`)
      .join(', ') || '—'
  )
}

export function createTools(ctx: Ctx) {
  return {
    search_restaurants: (f: svc.SearchFilters) =>
      run(ctx, 'search_restaurants', describe(f), () => svc.searchRestaurants(ctx.userId, f), (r) =>
        `${r.results.length} restaurant(s) in ${r.city}`,
      ),

    get_menu: (restaurantId: string, f: Parameters<typeof svc.getMenu>[2] = {}) =>
      run(ctx, 'get_menu', describe({ restaurantId, ...f }), () => svc.getMenu(ctx.userId, restaurantId, f), (r) =>
        `${r.items.length} dish(es) from ${r.restaurant.name}`,
      ),

    add_to_cart: (input: Parameters<typeof svc.addToCart>[1]) =>
      run(ctx, 'add_to_cart', describe(input), () => svc.addToCart(ctx.userId, input), (c) =>
        `${c.itemCount} item(s), demo total ₹${c.total}. ${c.pricingDisclosure}`,
      ),

    view_cart: () =>
      run(ctx, 'view_cart', '—', () => svc.viewCart(ctx.userId), (c) =>
        c.itemCount ? `${c.itemCount} item(s), demo total ₹${c.total}. ${c.pricingDisclosure}` : 'Cart is empty',
      ),

    preview_order: () =>
      run(
        ctx,
        'preview_order',
        '—',
        () => svc.previewOrder(ctx.userId),
        (p) => `Confirmation ${maskId(p.confirmationId)} for demo total ₹${p.cart.total}. ${p.cart.pricingDisclosure}`,
        'awaiting_confirmation',
      ),

    place_order: (input: { confirmationId: string; pricingPolicyAcknowledged: boolean; highValueAcknowledged?: boolean }) =>
      run(
        ctx,
        'place_order',
        describe({ confirmationId: maskId(input.confirmationId), pricingPolicyAcknowledged: input.pricingPolicyAcknowledged, highValueAcknowledged: input.highValueAcknowledged }),
        () => svc.placeOrder(ctx.userId, input),
        (r) => `${r.duplicate ? 'Already placed' : 'Placed'} ${r.order.id} (${r.order.status})`,
      ),

    track_order: (orderId?: string) =>
      run(
        ctx,
        'track_order',
        describe({ orderId }),
        async () => (orderId ? [await svc.trackOrder(ctx.userId, orderId)] : (await svc.listOrders(ctx.userId)).slice(0, 5)),
        (os) => (os.length ? os.map((o) => `${o.id}: ${o.status}`).join('; ') : 'No orders yet'),
      ),

    cancel_order: (orderId: string) =>
      run(ctx, 'cancel_order', describe({ orderId }), () => svc.cancelOrder(ctx.userId, orderId), (o) =>
        `${o.id} is ${o.status}`,
      ),
  }
}

export async function listToolRuns(userId: string, limit = 40): Promise<ToolRun[]> {
  const rows = await db
    .select()
    .from(toolRuns)
    .where(and(eq(toolRuns.userId, userId), inArray(toolRuns.tool, [...TOOL_NAMES])))
    .orderBy(desc(toolRuns.createdAt), desc(toolRuns.id))
    .limit(limit)
  return rows.map((r) => ({
    ...r,
    status: r.status as ToolRun['status'],
    createdAt: r.createdAt.toISOString(),
  }))
}
