import fs from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

function requireDatabaseUrl() {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is required.')
  }
}

export async function migrate() {
  requireDatabaseUrl()
  const { default: pg } = await import('pg')
  const { Pool } = pg
  const pool = new Pool({ connectionString: process.env.DATABASE_URL })
  const client = await pool.connect()
  let advisoryLockHeld = false

  try {
    await client.query('SELECT pg_advisory_lock($1::bigint)', [742591034126])
    advisoryLockHeld = true

    await client.query('BEGIN')
    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS "schema_migrations" (
          "name" text PRIMARY KEY,
          "appliedAt" timestamp NOT NULL DEFAULT now()
        )
      `)
      await client.query('COMMIT')
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    }

    const scriptsDir = path.join(process.cwd(), 'scripts')
    const migrationDir = path.join(scriptsDir, 'migrations')
    const files = [
      { name: '001-schema.sql', fullPath: path.join(scriptsDir, '001-schema.sql') },
      ...(await fs.readdir(migrationDir))
        .filter((name) => /^\d+.*\.sql$/.test(name))
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
        .map((name) => ({ name, fullPath: path.join(migrationDir, name) })),
    ]

    for (const { name: file, fullPath } of files) {
      const [existing] = (await client.query(
        'SELECT 1 FROM "schema_migrations" WHERE "name" = $1',
        [file],
      )).rows
      if (existing) continue

      const sql = await fs.readFile(fullPath, 'utf8')
      await client.query('BEGIN')
      try {
        await client.query(sql)
        await client.query(
          'INSERT INTO "schema_migrations" ("name") VALUES ($1)',
          [file],
        )
        await client.query('COMMIT')
        console.log(`Applied migration ${file}`)
      } catch (error) {
        await client.query('ROLLBACK')
        throw new Error(`Migration ${file} failed: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
  } finally {
    if (advisoryLockHeld) {
      await client.query('SELECT pg_advisory_unlock($1::bigint)', [742591034126])
    }
    client.release()
    await pool.end()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  migrate().catch((error) => {
    console.error(error.message)
    process.exit(1)
  })
}
