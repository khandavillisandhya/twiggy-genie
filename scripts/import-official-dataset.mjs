import fs from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

export const OFFICIAL_CITIES = [
  'Bengaluru',
  'Mumbai',
  'Delhi',
  'Hyderabad',
  'Chennai',
  'Pune',
]

export const ALLERGEN_ALIASES = Object.freeze({
  peanut: 'peanuts',
  peanuts: 'peanuts',
  tree_nut: 'tree nuts',
  'tree nuts': 'tree nuts',
  dairy: 'dairy',
  gluten: 'gluten',
  soy: 'soy',
  egg: 'egg',
  fish: 'fish',
  shellfish: 'shellfish',
  sesame: 'sesame',
})

export const OFFICIAL_ALLERGEN_VALUES = Object.freeze(new Set(Object.keys(ALLERGEN_ALIASES)))

export function normalizeAllergen(value) {
  if (typeof value !== 'string') {
    throw new Error('Allergen values must be strings.')
  }
  const normalized = value.trim().toLowerCase()
  if (!OFFICIAL_ALLERGEN_VALUES.has(normalized)) {
    throw new Error(`Unsupported allergen: ${value}`)
  }
  return ALLERGEN_ALIASES[normalized]
}

export function normalizeAllergens(values) {
  if (values === null) return null
  if (!Array.isArray(values)) {
    throw new Error('Allergens must be an array or null.')
  }

  const normalized = [...new Set(values.map(normalizeAllergen))]
  return normalized
}

export function normalizeDishDiet(value) {
  if (value === 'veg') return 'veg'
  if (value === 'egg') return 'egg'
  if (value === 'nonveg') return 'non_veg'
  throw new Error(`Unsupported official dish diet: ${value}`)
}

function isIntegerInRange(value, min, max) {
  return Number.isInteger(value) && value >= min && value <= max
}

function isFiniteNumberInRange(value, min, max) {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
}

function requireString(value, field) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`${field} must be a non-empty string.`)
  }
  return value.trim()
}

export function validateOfficialDataset(restaurants, dishes) {
  if (!Array.isArray(restaurants) || !Array.isArray(dishes)) {
    throw new Error('Restaurant and dish inputs must be arrays.')
  }
  if (restaurants.length !== 120) {
    throw new Error(`Expected 120 restaurants, received ${restaurants.length}.`)
  }
  if (dishes.length !== 3000) {
    throw new Error(`Expected 3000 dishes, received ${dishes.length}.`)
  }

  const normalizedRestaurants = []
  const restaurantIds = new Set()
  for (const [index, r] of restaurants.entries()) {
    const location = `restaurants[${index}]`
    if (!r || typeof r !== 'object') throw new Error(`${location} must be an object.`)

    const id = requireString(r.id, `${location}.id`)
    if (!/^R\d{3}$/.test(id)) throw new Error(`${location}.id must match R001-R120.`)
    if (restaurantIds.has(id)) throw new Error(`Duplicate restaurant id: ${id}`)
    restaurantIds.add(id)

    const city = requireString(r.city, `${location}.city`)
    if (!OFFICIAL_CITIES.includes(city)) throw new Error(`Unsupported restaurant city: ${city}`)
    if (!isFiniteNumberInRange(r.lat, -90, 90)) throw new Error(`${location}.lat is invalid.`)
    if (!isFiniteNumberInRange(r.lng, -180, 180)) throw new Error(`${location}.lng is invalid.`)
    if (!isFiniteNumberInRange(r.rating, 0, 5)) throw new Error(`${location}.rating is invalid.`)
    if (!isIntegerInRange(r.price_band, 1, 4)) throw new Error(`${location}.price_band is invalid.`)
    if (typeof r.is_open !== 'boolean') throw new Error(`${location}.is_open must be boolean.`)
    if (typeof r.open_hours !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d-(?:[01]\d|2[0-3]):[0-5]\d$/.test(r.open_hours)) {
      throw new Error(`${location}.open_hours is invalid.`)
    }

    normalizedRestaurants.push({
      id,
      name: requireString(r.name, `${location}.name`),
      city,
      cuisine: requireString(r.cuisine, `${location}.cuisine`),
      description: requireString(r.description, `${location}.description`),
      lat: r.lat,
      lng: r.lng,
      rating: r.rating,
      openHours: r.open_hours,
      isOpen: r.is_open,
      priceBand: r.price_band,
    })
  }

  const normalizedDishes = []
  const dishIds = new Set()
  const dishesPerRestaurant = new Map()
  for (const [index, d] of dishes.entries()) {
    const location = `dishes[${index}]`
    if (!d || typeof d !== 'object') throw new Error(`${location} must be an object.`)

    const id = requireString(d.id, `${location}.id`)
    if (!/^D\d{4}$/.test(id)) throw new Error(`${location}.id must match D0001-D3000.`)
    if (dishIds.has(id)) throw new Error(`Duplicate dish id: ${id}`)
    dishIds.add(id)

    const restaurantId = requireString(d.restaurant_id, `${location}.restaurant_id`)
    if (!restaurantIds.has(restaurantId)) {
      throw new Error(`${location}.restaurant_id references missing restaurant ${restaurantId}.`)
    }

    const diet = normalizeDishDiet(d.veg_type)
    if (typeof d.jain_friendly !== 'boolean') throw new Error(`${location}.jain_friendly must be boolean.`)
    if (!isIntegerInRange(d.spice_level, 0, 5)) throw new Error(`${location}.spice_level is invalid.`)
    if (!isFiniteNumberInRange(d.rating, 0, 5)) throw new Error(`${location}.rating is invalid.`)
    if (!Number.isInteger(d.price) || d.price <= 0) throw new Error(`${location}.price is invalid.`)
    if (!Number.isInteger(d.prep_minutes) || d.prep_minutes < 0) throw new Error(`${location}.prep_minutes is invalid.`)

    const allergens = normalizeAllergens(d.allergens)
    dishesPerRestaurant.set(restaurantId, (dishesPerRestaurant.get(restaurantId) ?? 0) + 1)

    normalizedDishes.push({
      id,
      restaurantId,
      name: requireString(d.name, `${location}.name`),
      diet,
      isJain: d.jain_friendly,
      spiceLevel: d.spice_level,
      allergens,
      price: d.price,
      prepMinutes: d.prep_minutes,
      rating: d.rating,
    })
  }

  if (restaurantIds.size !== 120) throw new Error('Restaurant IDs must be unique across exactly 120 records.')
  for (let number = 1; number <= 120; number += 1) {
    const expectedId = `R${String(number).padStart(3, '0')}`
    if (!restaurantIds.has(expectedId)) {
      throw new Error(`Missing expected restaurant ID: ${expectedId}`)
    }
  }
  for (let number = 1; number <= 3000; number += 1) {
    const expectedId = `D${String(number).padStart(4, '0')}`
    if (!dishIds.has(expectedId)) {
      throw new Error(`Missing expected dish ID: ${expectedId}`)
    }
  }
  for (const restaurantId of restaurantIds) {
    if ((dishesPerRestaurant.get(restaurantId) ?? 0) !== 25) {
      throw new Error(`Restaurant ${restaurantId} must have exactly 25 dishes.`)
    }
  }

  return { restaurants: normalizedRestaurants, dishes: normalizedDishes }
}

function parseArgs(argv) {
  const args = new Map()
  const normalizedArgv = argv[0] === '--' ? argv.slice(1) : argv
  for (let i = 0; i < normalizedArgv.length; i += 2) {
    if (!normalizedArgv[i].startsWith('--')) continue
    args.set(normalizedArgv[i].slice(2), normalizedArgv[i + 1])
  }
  return args
}

export async function readOfficialDataset(restaurantsPath, dishesPath) {
  const [restaurantsJson, dishesJson] = await Promise.all([
    fs.readFile(restaurantsPath, 'utf8'),
    fs.readFile(dishesPath, 'utf8'),
  ])
  return validateOfficialDataset(JSON.parse(restaurantsJson), JSON.parse(dishesJson))
}

export async function importOfficialDataset(restaurantsPath, dishesPath) {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required.')

  const validated = await readOfficialDataset(restaurantsPath, dishesPath)
  const { default: pg } = await import('pg')
  const { Pool } = pg
  const pool = new Pool({ connectionString: process.env.DATABASE_URL })
  const client = await pool.connect()

  try {
    await client.query('BEGIN')
    for (const restaurant of validated.restaurants) {
      await client.query(
        `INSERT INTO "restaurants"
          ("id","name","cuisines","city","description","rating","isOpen","lat","lng","openHours","priceBand")
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         ON CONFLICT ("id") DO UPDATE SET
          "name"=EXCLUDED."name",
          "cuisines"=EXCLUDED."cuisines",
          "city"=EXCLUDED."city",
          "description"=EXCLUDED."description",
          "rating"=EXCLUDED."rating",
          "isOpen"=EXCLUDED."isOpen",
          "lat"=EXCLUDED."lat",
          "lng"=EXCLUDED."lng",
          "openHours"=EXCLUDED."openHours",
          "priceBand"=EXCLUDED."priceBand"`,
        [
          restaurant.id,
          restaurant.name,
          [restaurant.cuisine],
          restaurant.city,
          restaurant.description,
          restaurant.rating,
          restaurant.isOpen,
          restaurant.lat,
          restaurant.lng,
          restaurant.openHours,
          restaurant.priceBand,
        ],
      )
    }

    for (const dish of validated.dishes) {
      await client.query(
        `INSERT INTO "menu_items"
          ("id","restaurantId","name","description","category","price","diet","isJain","spiceLevel","ingredients","prepMinutes","rating","allergens","available")
         VALUES ($1,$2,$3,NULL,NULL,$4,$5,$6,$7,NULL,$8,$9,$10,true)
         ON CONFLICT ("id") DO UPDATE SET
          "restaurantId"=EXCLUDED."restaurantId",
          "name"=EXCLUDED."name",
          "description"=NULL,
          "category"=NULL,
          "price"=EXCLUDED."price",
          "diet"=EXCLUDED."diet",
          "isJain"=EXCLUDED."isJain",
          "spiceLevel"=EXCLUDED."spiceLevel",
          "ingredients"=NULL,
          "prepMinutes"=EXCLUDED."prepMinutes",
          "rating"=EXCLUDED."rating",
          "allergens"=EXCLUDED."allergens",
          "available"=true`,
        [
          dish.id,
          dish.restaurantId,
          dish.name,
          dish.price,
          dish.diet,
          dish.isJain,
          dish.spiceLevel,
          dish.prepMinutes,
          dish.rating,
          dish.allergens,
        ],
      )
    }

    await client.query('COMMIT')
    return {
      restaurants: validated.restaurants.length,
      dishes: validated.dishes.length,
    }
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
    await pool.end()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const args = parseArgs(process.argv.slice(2))
  const defaultRoot = 'C:\\Users\\khand\\Downloads\\1797832421911-twiggy_genie_v1\\twiggy_genie_v1'
  const restaurantsPath =
    args.get('restaurants') ??
    process.env.OFFICIAL_RESTAURANTS_JSON ??
    path.join(defaultRoot, 'restaurants.json')
  const dishesPath =
    args.get('dishes') ??
    process.env.OFFICIAL_DISHES_JSON ??
    path.join(defaultRoot, 'dishes.json')

  importOfficialDataset(restaurantsPath, dishesPath)
    .then((result) => console.log(`Imported ${result.restaurants} restaurants and ${result.dishes} dishes.`))
    .catch((error) => {
      console.error(error instanceof Error ? error.message : String(error))
      process.exit(1)
    })
}
