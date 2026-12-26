ALTER TABLE "restaurants"
  ALTER COLUMN "area" DROP NOT NULL,
  ALTER COLUMN "priceForTwo" DROP NOT NULL,
  ALTER COLUMN "deliveryMins" DROP NOT NULL,
  ALTER COLUMN "deliveryFee" DROP NOT NULL,
  ALTER COLUMN "isPureVeg" DROP NOT NULL,
  ALTER COLUMN "imageUrl" DROP NOT NULL;

ALTER TABLE "restaurants"
  ADD COLUMN IF NOT EXISTS "lat" numeric(9,6),
  ADD COLUMN IF NOT EXISTS "lng" numeric(9,6),
  ADD COLUMN IF NOT EXISTS "openHours" text,
  ADD COLUMN IF NOT EXISTS "priceBand" integer;

ALTER TABLE "menu_items"
  ALTER COLUMN "description" DROP NOT NULL,
  ALTER COLUMN "category" DROP NOT NULL;

ALTER TABLE "menu_items"
  ADD COLUMN IF NOT EXISTS "ingredients" text[],
  ADD COLUMN IF NOT EXISTS "prepMinutes" integer,
  ADD COLUMN IF NOT EXISTS "rating" numeric(2,1);

ALTER TABLE "orders"
  ALTER COLUMN "etaMinutes" DROP NOT NULL;

CREATE INDEX IF NOT EXISTS "restaurants_city_idx"
  ON "restaurants" ("city");

CREATE INDEX IF NOT EXISTS "restaurants_isOpen_idx"
  ON "restaurants" ("isOpen");

CREATE INDEX IF NOT EXISTS "menu_items_restaurant_idx"
  ON "menu_items" ("restaurantId");

CREATE INDEX IF NOT EXISTS "menu_items_available_idx"
  ON "menu_items" ("available");
