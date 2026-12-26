-- Mirrors lib/db/schema.ts. Idempotent: safe to run more than once.

CREATE TABLE IF NOT EXISTS "user" (
  "id" text PRIMARY KEY,
  "name" text NOT NULL,
  "email" text NOT NULL UNIQUE,
  "emailVerified" boolean NOT NULL DEFAULT false,
  "image" text,
  "createdAt" timestamp NOT NULL DEFAULT now(),
  "updatedAt" timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "session" (
  "id" text PRIMARY KEY,
  "expiresAt" timestamp NOT NULL,
  "token" text NOT NULL UNIQUE,
  "createdAt" timestamp NOT NULL DEFAULT now(),
  "updatedAt" timestamp NOT NULL DEFAULT now(),
  "ipAddress" text,
  "userAgent" text,
  "userId" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS "account" (
  "id" text PRIMARY KEY,
  "accountId" text NOT NULL,
  "providerId" text NOT NULL,
  "userId" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "accessToken" text,
  "refreshToken" text,
  "idToken" text,
  "accessTokenExpiresAt" timestamp,
  "refreshTokenExpiresAt" timestamp,
  "scope" text,
  "password" text,
  "createdAt" timestamp NOT NULL DEFAULT now(),
  "updatedAt" timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "verification" (
  "id" text PRIMARY KEY,
  "identifier" text NOT NULL,
  "value" text NOT NULL,
  "expiresAt" timestamp NOT NULL,
  "createdAt" timestamp DEFAULT now(),
  "updatedAt" timestamp DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "profiles" (
  "userId" text PRIMARY KEY REFERENCES "user"("id") ON DELETE CASCADE,
  "phone" text,
  "address" text NOT NULL,
  "city" text NOT NULL,
  "diet" text NOT NULL,
  "allergens" text[] NOT NULL DEFAULT '{}',
  "budget" integer NOT NULL,
  "updatedAt" timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "restaurants" (
  "id" text PRIMARY KEY,
  "name" text NOT NULL,
  "cuisines" text[] NOT NULL,
  "city" text NOT NULL,
  "area" text,
  "description" text NOT NULL,
  "rating" numeric(2,1) NOT NULL,
  "priceForTwo" integer,
  "deliveryMins" integer,
  "deliveryFee" integer,
  "isOpen" boolean NOT NULL DEFAULT true,
  "isPureVeg" boolean,
  "imageUrl" text,
  "lat" numeric(9,6),
  "lng" numeric(9,6),
  "openHours" text,
  "priceBand" integer
);

CREATE TABLE IF NOT EXISTS "menu_items" (
  "id" text PRIMARY KEY,
  "restaurantId" text NOT NULL REFERENCES "restaurants"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "description" text,
  "category" text,
  "price" integer NOT NULL,
  "diet" text NOT NULL,
  "isJain" boolean NOT NULL DEFAULT false,
  "spiceLevel" integer NOT NULL DEFAULT 0,
  "ingredients" text[],
  "prepMinutes" integer,
  "rating" numeric(2,1),
  "allergens" text[],
  "available" boolean NOT NULL DEFAULT true
);
CREATE INDEX IF NOT EXISTS "menu_items_restaurant_idx" ON "menu_items" ("restaurantId");

CREATE TABLE IF NOT EXISTS "carts" (
  "userId" text PRIMARY KEY REFERENCES "user"("id") ON DELETE CASCADE,
  "restaurantId" text,
  "version" integer NOT NULL DEFAULT 0,
  "updatedAt" timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "cart_items" (
  "id" serial PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "menuItemId" text NOT NULL,
  "quantity" integer NOT NULL,
  "addedAt" timestamp NOT NULL DEFAULT now(),
  UNIQUE ("userId", "menuItemId")
);

CREATE TABLE IF NOT EXISTS "order_previews" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "cartVersion" integer NOT NULL,
  "snapshot" jsonb NOT NULL,
  "total" integer NOT NULL,
  "requiresHighValueAck" boolean NOT NULL DEFAULT false,
  "expiresAt" timestamp NOT NULL,
  "usedAt" timestamp,
  "orderId" text,
  "createdAt" timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "orders" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "restaurantId" text NOT NULL,
  "restaurantName" text NOT NULL,
  "items" jsonb NOT NULL,
  "subtotal" integer NOT NULL,
  "deliveryFee" integer NOT NULL,
  "taxes" integer NOT NULL,
  "total" integer NOT NULL,
  "address" text NOT NULL,
  "city" text NOT NULL,
  "status" text NOT NULL,
  "etaMinutes" integer,
  "confirmationId" text NOT NULL UNIQUE,
  "placedAt" timestamp NOT NULL DEFAULT now(),
  "statusUpdatedAt" timestamp NOT NULL DEFAULT now(),
  "cancelledAt" timestamp
);
CREATE INDEX IF NOT EXISTS "orders_user_idx" ON "orders" ("userId", "placedAt" DESC);

CREATE TABLE IF NOT EXISTS "tool_runs" (
  "id" serial PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "tool" text NOT NULL,
  "source" text NOT NULL,
  "inputSummary" text NOT NULL,
  "status" text NOT NULL,
  "resultSummary" text,
  "error" text,
  "durationMs" integer,
  "createdAt" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "tool_runs_user_idx" ON "tool_runs" ("userId", "createdAt" DESC);
