import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import { loadCoreConfig } from "../config.js";

export async function runMigrations(
  pool: Pool,
  dimensions = 1024,
): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    await client.query("CREATE EXTENSION IF NOT EXISTS vector;");
    await client.query("CREATE EXTENSION IF NOT EXISTS pg_trgm;");
    await client.query('CREATE EXTENSION IF NOT EXISTS "pgcrypto";');

    await client.query(`
      CREATE TABLE IF NOT EXISTS items (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        canonical_key TEXT NOT NULL UNIQUE,
        kind TEXT NOT NULL DEFAULT 'bookmark',
        title TEXT NOT NULL,
        url TEXT,
        description TEXT NOT NULL DEFAULT '',
        content_snapshot TEXT NOT NULL DEFAULT '',
        metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
        status TEXT NOT NULL DEFAULT 'inbox',
        summary TEXT NOT NULL DEFAULT '',
        key_features JSONB NOT NULL DEFAULT '[]'::jsonb,
        tech_stack JSONB NOT NULL DEFAULT '[]'::jsonb,
        inputs TEXT[] NOT NULL DEFAULT '{}',
        outputs TEXT[] NOT NULL DEFAULT '{}',
        requirements JSONB NOT NULL DEFAULT '{}'::jsonb,
        why_interesting TEXT NOT NULL DEFAULT '',
        integration_ideas TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        fact_embedding vector(${dimensions}),
        context_embedding vector(${dimensions}),
        io_embedding vector(${dimensions}),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS tags (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        name TEXT NOT NULL UNIQUE,
        category TEXT NOT NULL DEFAULT 'general'
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS item_tags (
        item_id UUID NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        tag_id UUID NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
        PRIMARY KEY (item_id, tag_id)
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS item_relations (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        source_item_id UUID NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        target_item_id UUID NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        relation_type TEXT NOT NULL,
        reason TEXT NOT NULL DEFAULT '',
        confidence REAL NOT NULL DEFAULT 0.9,
        created_by TEXT NOT NULL DEFAULT 'ai',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT item_relations_no_self_loop CHECK (source_item_id <> target_item_id)
      );
    `);

    await client.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS item_relations_unique_edge
        ON item_relations (source_item_id, target_item_id, relation_type);
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value JSONB NOT NULL DEFAULT '{}'::jsonb,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS items_kind_status_idx
        ON items (kind, status);
    `);

    // Trigram indexes for multilingual lexical search
    await client.query(`
      CREATE INDEX IF NOT EXISTS items_title_trgm_idx
        ON items USING gin (title gin_trgm_ops);
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS items_summary_trgm_idx
        ON items USING gin (summary gin_trgm_ops);
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS items_why_trgm_idx
        ON items USING gin (why_interesting gin_trgm_ops);
    `);

    // HNSW vector indexes for 3-channel cosine similarity
    await client.query(`
      CREATE INDEX IF NOT EXISTS items_fact_embedding_hnsw_idx
        ON items USING hnsw (fact_embedding vector_cosine_ops);
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS items_context_embedding_hnsw_idx
        ON items USING hnsw (context_embedding vector_cosine_ops);
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS items_io_embedding_hnsw_idx
        ON items USING hnsw (io_embedding vector_cosine_ops);
    `);

    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  fileURLToPath(import.meta.url) === process.argv[1];

if (isDirectExecution) {
  const config = loadCoreConfig();
  const pool = new Pool({ connectionString: config.databaseUrl });
  runMigrations(pool, config.embeddingDimensions)
    .then(() => {
      console.log("[db:migrate] Migrations applied successfully.");
    })
    .catch((err) => {
      console.error("[db:migrate] Migration failed:", err);
      process.exitCode = 1;
    })
    .finally(async () => {
      await pool.end();
    });
}
