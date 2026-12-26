import { z } from 'zod'
import { ALLERGENS, CITIES, DIETS } from './types.ts'

export const profileSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  phone: z
    .string()
    .trim()
    .regex(/^[0-9+\-\s]{7,16}$/, 'Enter a valid phone number')
    .nullable()
    .optional()
    .transform((v) => v || null),
  address: z.string().trim().min(8, 'Enter your full delivery address').max(240),
  city: z.enum(CITIES),
  diet: z.enum(DIETS),
  allergens: z.array(z.enum(ALLERGENS)).max(ALLERGENS.length),
  budget: z.coerce.number().int().min(100, 'Minimum budget is ₹100').max(20000),
})

export const searchSchema = z.object({
  query: z.string().trim().max(80).optional(),
  dishQuery: z.string().trim().min(1).max(80).optional(),
  cuisine: z.string().trim().max(40).optional(),
  vegOnly: z.coerce.boolean().optional(),
  maxDishPrice: z.coerce.number().int().positive().max(10000).optional(),
  minRating: z.coerce.number().min(0).max(5).optional(),
  maxDeliveryMins: z.coerce.number().int().positive().max(180).optional(),
  minSpiceLevel: z.coerce.number().int().min(0).max(5).optional(),
  maxSpiceLevel: z.coerce.number().int().min(0).max(5).optional(),
  openOnly: z.coerce.boolean().optional(),
})

export const menuFilterSchema = z.object({
  query: z.string().trim().max(80).optional(),
  diet: z.enum(['veg', 'egg', 'non_veg']).optional(),
  safeOnly: z.coerce.boolean().optional(),
})

export const cartMutationSchema = z.object({
  menuItemId: z.string().min(1).max(64),
  quantity: z.number().int().min(0).max(20),
  mode: z.enum(['add', 'set']),
  replaceCart: z.boolean().optional(),
})

export const placeOrderSchema = z.object({
  confirmationId: z.string().min(4).max(64),
  pricingPolicyAcknowledged: z.boolean(),
  highValueAcknowledged: z.boolean().optional(),
})
