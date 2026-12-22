import { Prisma } from "@prisma/client";

const SAFE_SCHEMA_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

/**
 * Resolves the active PostgreSQL schema name from DATABASE_URL's `?schema=` parameter.
 * Defaults to "public" so fresh Neon/Supabase databases work out of the box, while
 * shared Supabase databases can isolate tables with `?schema=prowider` even under PgBouncer.
 */
export function getDbSchemaName(): string {
  const url = process.env.DATABASE_URL;
  if (!url) return "public";
  try {
    const parsed = new URL(url);
    const schema = parsed.searchParams.get("schema");
    if (schema && SAFE_SCHEMA_RE.test(schema)) {
      return schema;
    }
  } catch {
    // Fallback to public if URL cannot be parsed
  }
  return "public";
}

export function qualifiedTable(tableName: string): Prisma.Sql {
  if (!SAFE_SCHEMA_RE.test(tableName)) {
    throw new Error(`Invalid table name: ${tableName}`);
  }
  const schema = getDbSchemaName();
  return Prisma.raw(`"${schema}"."${tableName}"`);
}
