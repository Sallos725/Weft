import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema.js";

export type Database = NodePgDatabase<typeof schema>;

export interface DbConnection {
  pool: Pool;
  db: Database;
}

export function createDb(databaseUrl: string): DbConnection {
  const pool = new Pool({
    connectionString: databaseUrl,
  });
  const db = drizzle(pool, { schema });
  return { pool, db };
}
