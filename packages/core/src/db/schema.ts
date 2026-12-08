import {
  customType,
  jsonb,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { ItemMetadata, ItemRequirements } from "../types.js";

export const vector = customType<{
  data: number[];
  driverData: string;
  config: { dimensions?: number };
}>({
  dataType(config) {
    return config?.dimensions ? `vector(${config.dimensions})` : "vector";
  },
  toDriver(value: number[]): string {
    return `[${value.join(",")}]`;
  },
  fromDriver(value: string): number[] {
    if (!value) return [];
    const trimmed = value.trim().replace(/^\[/, "").replace(/\]$/, "");
    if (!trimmed) return [];
    return trimmed.split(",").map(Number);
  },
});

export const items = pgTable("items", {
  id: uuid("id").defaultRandom().primaryKey(),
  canonicalKey: text("canonical_key").notNull().unique(),
  kind: text("kind").notNull().default("bookmark"),
  title: text("title").notNull(),
  url: text("url"),
  description: text("description").notNull().default(""),
  contentSnapshot: text("content_snapshot").notNull().default(""),
  metadata: jsonb("metadata").$type<ItemMetadata>().notNull().default({}),

  status: text("status").notNull().default("inbox"),
  summary: text("summary").notNull().default(""),
  keyFeatures: jsonb("key_features").$type<string[]>().notNull().default([]),
  techStack: jsonb("tech_stack").$type<string[]>().notNull().default([]),
  inputs: text("inputs").array().notNull().default([]),
  outputs: text("outputs").array().notNull().default([]),
  requirements: jsonb("requirements")
    .$type<ItemRequirements>()
    .notNull()
    .default({}),

  whyInteresting: text("why_interesting").notNull().default(""),
  integrationIdeas: text("integration_ideas").notNull().default(""),
  notes: text("notes").notNull().default(""),

  factEmbedding: vector("fact_embedding", { dimensions: 1024 }),
  contextEmbedding: vector("context_embedding", { dimensions: 1024 }),
  ioEmbedding: vector("io_embedding", { dimensions: 1024 }),

  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const tags = pgTable("tags", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull().unique(),
  category: text("category").notNull().default("general"),
});

export const itemTags = pgTable(
  "item_tags",
  {
    itemId: uuid("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    tagId: uuid("tag_id")
      .notNull()
      .references(() => tags.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ columns: [table.itemId, table.tagId] })],
);

export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<Record<string, unknown>>().notNull().default({}),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const itemRelations = pgTable(
  "item_relations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sourceItemId: uuid("source_item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    targetItemId: uuid("target_item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    relationType: text("relation_type").notNull(),
    reason: text("reason").notNull().default(""),
    confidence: real("confidence").notNull().default(0.9),
    createdBy: text("created_by").notNull().default("ai"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("item_relations_unique_edge").on(
      table.sourceItemId,
      table.targetItemId,
      table.relationType,
    ),
  ],
);
