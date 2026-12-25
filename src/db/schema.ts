import { pgTable, serial, varchar, doublePrecision, jsonb, timestamp, text, integer } from "drizzle-orm/pg-core";

export const projects = pgTable("projects", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  antennaType: varchar("antenna_type", { length: 100 }).notNull(),
  frequencyGhz: doublePrecision("frequency_ghz").notNull(),
  substrate: varchar("substrate", { length: 100 }).notNull(),
  gainDbi: doublePrecision("gain_dbi"),
  efficiency: doublePrecision("efficiency"),
  s11Db: doublePrecision("s11_db"),
  vswr: doublePrecision("vswr"),
  bandwidthGhz: doublePrecision("bandwidth_ghz"),
  params: jsonb("params"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const analyses = pgTable("analyses", {
  id: serial("id").primaryKey(),
  fileName: varchar("file_name", { length: 500 }).notNull(),
  fileType: varchar("file_type", { length: 100 }).notNull(),
  fileSize: integer("file_size"),
  detectedFreqGhz: doublePrecision("detected_freq_ghz"),
  gainDbi: doublePrecision("gain_dbi"),
  s11Db: doublePrecision("s11_db"),
  vswr: doublePrecision("vswr"),
  efficiency: doublePrecision("efficiency"),
  result: jsonb("result"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const chatLogs = pgTable("chat_logs", {
  id: serial("id").primaryKey(),
  role: varchar("role", { length: 20 }).notNull(),
  message: text("message").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

// Full-time built-in AI Core (keyless): persistent memory, auto-sorted organizer, activity log
export const aiMemory = pgTable("ai_memory", {
  key: varchar("key", { length: 100 }).primaryKey(),
  value: jsonb("value"),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const aiItems = pgTable("ai_items", {
  id: serial("id").primaryKey(),
  refKey: varchar("ref_key", { length: 300 }).notNull().unique(),
  category: varchar("category", { length: 80 }).notNull(),
  title: text("title").notNull(),
  summary: text("summary"),
  tags: jsonb("tags"),
  source: varchar("source", { length: 120 }),
  priority: varchar("priority", { length: 20 }).notNull().default("Normal"),
  meta: jsonb("meta"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const aiActivity = pgTable("ai_activity", {
  id: serial("id").primaryKey(),
  kind: varchar("kind", { length: 60 }).notNull().default("info"),
  message: text("message").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});
