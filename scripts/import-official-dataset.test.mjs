import test from 'node:test'
import assert from 'node:assert/strict'
import {
  normalizeAllergens,
  normalizeDishDiet,
  validateOfficialDataset,
} from './import-official-dataset.mjs'

function restaurantFixture(index) {
  return {
    id: `R${String(index).padStart(3, '0')}`,
    name: `Restaurant ${index}`,
    city: ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'][(index - 1) % 6],
    cuisine: 'South Indian',
    description: 'Official restaurant description.',
    lat: 12 + index * 0.001,
    lng: 77 + index * 0.001,
    rating: 4.2,
    open_hours: '10:00-23:00',
    is_open: true,
    price_band: 2,
  }
}

function fixture() {
  const restaurants = Array.from({ length: 120 }, (_, i) => restaurantFixture(i + 1))
  const dishes = []
  let dishNumber = 1
  for (const restaurant of restaurants) {
    for (let i = 0; i < 25; i += 1) {
      dishes.push({
        id: `D${String(dishNumber).padStart(4, '0')}`,
        restaurant_id: restaurant.id,
        name: `Dish ${dishNumber}`,
        veg_type: i % 3 === 0 ? 'veg' : i % 3 === 1 ? 'egg' : 'nonveg',
        jain_friendly: i % 2 === 0,
        spice_level: i % 6,
        allergens: i % 2 === 0 ? [] : ['peanut', 'tree_nut'],
        price: 200,
        prep_minutes: 15,
        rating: 4.1,
      })
      dishNumber += 1
    }
  }
  return { restaurants, dishes }
}

test('normalizes official diets and allergens', () => {
  assert.equal(normalizeDishDiet('veg'), 'veg')
  assert.equal(normalizeDishDiet('egg'), 'egg')
  assert.equal(normalizeDishDiet('nonveg'), 'non_veg')
  assert.deepEqual(normalizeAllergens([]), [])
  assert.equal(normalizeAllergens(null), null)
  assert.deepEqual(normalizeAllergens(['peanut', 'tree_nut']), ['peanuts', 'tree nuts'])
})

test('validates exact official counts and stable ID relationships', () => {
  const { restaurants, dishes } = fixture()
  const validated = validateOfficialDataset(restaurants, dishes)
  assert.equal(validated.restaurants.length, 120)
  assert.equal(validated.dishes.length, 3000)
  assert.equal(validated.restaurants[0].id, 'R001')
  assert.equal(validated.dishes[0].id, 'D0001')
})

test('rejects invalid restaurant count before database changes', () => {
  const { restaurants, dishes } = fixture()
  assert.throws(
    () => validateOfficialDataset(restaurants.slice(0, 119), dishes),
    /Expected 120 restaurants/,
  )
})

test('rejects invalid dish count before database changes', () => {
  const { restaurants, dishes } = fixture()
  assert.throws(
    () => validateOfficialDataset(restaurants, dishes.slice(0, 2999)),
    /Expected 3000 dishes/,
  )
})

test('rejects missing restaurant relationship', () => {
  const { restaurants, dishes } = fixture()
  dishes[0].restaurant_id = 'R999'
  assert.throws(
    () => validateOfficialDataset(restaurants, dishes),
    /references missing restaurant/,
  )
})

test('rejects unsupported allergens and invalid spice levels', () => {
  const { restaurants, dishes } = fixture()
  dishes[0].allergens = ['invented_allergen']
  assert.throws(
    () => validateOfficialDataset(restaurants, dishes),
    /Unsupported allergen/,
  )

  dishes[0].allergens = []
  dishes[0].spice_level = 6
  assert.throws(
    () => validateOfficialDataset(restaurants, dishes),
    /spice_level is invalid/,
  )
})

test('rejects duplicate restaurant and dish stable IDs', () => {
  const { restaurants, dishes } = fixture()
  restaurants[1].id = restaurants[0].id
  for (const dish of dishes) {
    if (dish.restaurant_id === restaurants[1].id) {
      dish.restaurant_id = restaurants[0].id
    }
  }
  assert.throws(
    () => validateOfficialDataset(restaurants, dishes),
    /Duplicate restaurant id/,
  )

  const secondFixture = fixture()
  secondFixture.dishes[1].id = secondFixture.dishes[0].id
  assert.throws(
    () => validateOfficialDataset(secondFixture.restaurants, secondFixture.dishes),
    /Duplicate dish id/,
  )
})
