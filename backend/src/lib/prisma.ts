import { Prisma, PrismaClient } from "@prisma/client";

const schemaByClient = new WeakMap<PrismaClient, string>();
const SCHEMA_NAME_REGEX = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * Reads the `schema` query parameter Prisma uses to qualify ORM queries
 * (`postgresql://…?schema=inkwell_test`), falling back to `public`.
 */
export function schemaFromDatabaseUrl(databaseUrl: string): string {
  try {
    const schema = new URL(databaseUrl).searchParams.get("schema");
    if (schema && SCHEMA_NAME_REGEX.test(schema)) return schema;
  } catch {
    // Unparseable URLs fall through to the default schema.
  }
  return "public";
}

/**
 * Prisma's `?schema=` parameter qualifies ORM queries automatically, but it
 * does not change the connection's `search_path`. Raw SQL (`$queryRaw`) and
 * therefore the helpers that use it must qualify table names themselves; this
 * returns the schema to use for a client created by `createPrismaClient`.
 */
export function getDatabaseSchema(prisma: PrismaClient): string {
  return schemaByClient.get(prisma) ?? "public";
}

/**
 * Builds a schema-qualified, double-quoted table reference for use inside
 * `Prisma.sql` templates. `table` is always an internal constant and the
 * schema is validated when the client is created, so this cannot inject SQL.
 */
export function tableRef(prisma: PrismaClient, table: string): Prisma.Sql {
  return Prisma.raw(`"${getDatabaseSchema(prisma)}"."${table}"`);
}

export function createPrismaClient(databaseUrl: string, logQueries = false): PrismaClient {
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is required.");
  }

  const client = new PrismaClient({
    datasourceUrl: databaseUrl,
    log: logQueries ? ["warn", "error"] : ["error"],
    // Hosted/serverless Postgres (e.g. Neon) can add hundreds of milliseconds
    // per statement. Prisma's defaults (2s wait / 5s transaction) are too tight
    // for multi-statement interactive transactions such as tag upserts.
    transactionOptions: {
      maxWait: 10_000,
      timeout: 15_000,
    },
  });
  schemaByClient.set(client, schemaFromDatabaseUrl(databaseUrl));
  return client;
}
