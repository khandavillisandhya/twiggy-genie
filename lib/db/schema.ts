import {
  pgTable,
  text,
  timestamp,
  boolean,
  integer,
  numeric,
  serial,
  jsonb,
  unique,
} from 'drizzle-orm/pg-core'

// --- Better Auth required tables -------------------------------------------

export const user = pgTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('emailVerified').notNull().default(false),
  image: text('image'),
  createdAt: timestamp('createdAt').notNull().defaultNow(),
  updatedAt: timestamp('updatedAt').notNull().defaultNow(),
})

export const session = pgTable('session', {
  id: text('id').primaryKey(),
  expiresAt: timestamp('expiresAt').notNull(),
  token: text('token').notNull().unique(),
  createdAt: timestamp('createdAt').notNull().defaultNow(),
  updatedAt: timestamp('updatedAt').notNull().defaultNow(),
  ipAddress: text('ipAddress'),
  userAgent: text('userAgent'),
  userId: text('userId')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
})

export const account = pgTable('account', {
  id: text('id').primaryKey(),
  accountId: text('accountId').notNull(),
  providerId: text('providerId').notNull(),
  userId: text('userId')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  accessToken: text('accessToken'),
  refreshToken: text('refreshToken'),
  idToken: text('idToken'),
  accessTokenExpiresAt: timestamp('accessTokenExpiresAt'),
  refreshTokenExpiresAt: timestamp('refreshTokenExpiresAt'),
  scope: text('scope'),
  password: text('password'),
  createdAt: timestamp('createdAt').notNull().defaultNow(),
  updatedAt: timestamp('updatedAt').notNull().defaultNow(),
})

export const verification = pgTable('verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: timestamp('expiresAt').notNull(),
  createdAt: timestamp('createdAt').defaultNow(),
  updatedAt: timestamp('updatedAt').defaultNow(),
})

// --- App tables ------------------------------------------------------------

export const profiles = pgTable('profiles', {
  userId: text('userId').primaryKey(),
  phone: text('phone'),
  address: text('address').notNull(),
  city: text('city').notNull(),
  diet: text('diet').notNull(),
  allergens: text('allergens').array().notNull().default([]),
  budget: integer('budget').notNull(),
  updatedAt: timestamp('updatedAt').notNull().defaultNow(),
})

export const restaurants = pgTable('restaurants', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  cuisines: text('cuisines').array().notNull(),
  city: text('city').notNull(),
  area: text('area'),
  description: text('description').notNull(),
  rating: numeric('rating', { precision: 2, scale: 1 }).notNull(),
  priceForTwo: integer('priceForTwo'),
  deliveryMins: integer('deliveryMins'),
  deliveryFee: integer('deliveryFee'),
  isOpen: boolean('isOpen').notNull().default(true),
  isPureVeg: boolean('isPureVeg'),
  imageUrl: text('imageUrl'),
  lat: numeric('lat', { precision: 9, scale: 6 }),
  lng: numeric('lng', { precision: 9, scale: 6 }),
  openHours: text('openHours'),
  priceBand: integer('priceBand'),
})

export const menuItems = pgTable('menu_items', {
  id: text('id').primaryKey(),
  restaurantId: text('restaurantId').notNull(),
  name: text('name').notNull(),
  description: text('description'),
  category: text('category'),
  price: integer('price').notNull(),
  diet: text('diet').notNull(),
  isJain: boolean('isJain').notNull().default(false),
  spiceLevel: integer('spiceLevel').notNull().default(0),
  ingredients: text('ingredients').array(),
  prepMinutes: integer('prepMinutes'),
  rating: numeric('rating', { precision: 2, scale: 1 }),
  // NULL means allergen information has not been verified.
  allergens: text('allergens').array(),
  available: boolean('available').notNull().default(true),
})

export const carts = pgTable('carts', {
  userId: text('userId').primaryKey(),
  restaurantId: text('restaurantId'),
  version: integer('version').notNull().default(0),
  updatedAt: timestamp('updatedAt').notNull().defaultNow(),
})

export const cartItems = pgTable(
  'cart_items',
  {
    id: serial('id').primaryKey(),
    userId: text('userId').notNull(),
    menuItemId: text('menuItemId').notNull(),
    quantity: integer('quantity').notNull(),
    addedAt: timestamp('addedAt').notNull().defaultNow(),
  },
  (t) => [unique().on(t.userId, t.menuItemId)],
)

export const orderPreviews = pgTable('order_previews', {
  id: text('id').primaryKey(),
  userId: text('userId').notNull(),
  cartVersion: integer('cartVersion').notNull(),
  snapshot: jsonb('snapshot').notNull(),
  total: integer('total').notNull(),
  requiresHighValueAck: boolean('requiresHighValueAck').notNull().default(false),
  expiresAt: timestamp('expiresAt').notNull(),
  usedAt: timestamp('usedAt'),
  orderId: text('orderId'),
  createdAt: timestamp('createdAt').notNull().defaultNow(),
})

export const orders = pgTable('orders', {
  id: text('id').primaryKey(),
  userId: text('userId').notNull(),
  restaurantId: text('restaurantId').notNull(),
  restaurantName: text('restaurantName').notNull(),
  items: jsonb('items').notNull(),
  subtotal: integer('subtotal').notNull(),
  deliveryFee: integer('deliveryFee').notNull(),
  taxes: integer('taxes').notNull(),
  total: integer('total').notNull(),
  address: text('address').notNull(),
  city: text('city').notNull(),
  status: text('status').notNull(),
  etaMinutes: integer('etaMinutes'),
  confirmationId: text('confirmationId').notNull().unique(),
  placedAt: timestamp('placedAt').notNull().defaultNow(),
  statusUpdatedAt: timestamp('statusUpdatedAt').notNull().defaultNow(),
  cancelledAt: timestamp('cancelledAt'),
})

export const toolRuns = pgTable('tool_runs', {
  id: serial('id').primaryKey(),
  userId: text('userId').notNull(),
  tool: text('tool').notNull(),
  source: text('source').notNull(),
  inputSummary: text('inputSummary').notNull(),
  status: text('status').notNull(),
  resultSummary: text('resultSummary'),
  error: text('error'),
  durationMs: integer('durationMs'),
  createdAt: timestamp('createdAt').notNull().defaultNow(),
})
