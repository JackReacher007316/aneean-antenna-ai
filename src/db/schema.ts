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

export const githubPushes = pgTable("github_pushes", {
  id: serial("id").primaryKey(),
  repo: varchar("repo", { length: 255 }).notNull(),
  commitSha: varchar("commit_sha", { length: 100 }),
  commitUrl: text("commit_url"),
  branch: varchar("branch", { length: 100 }),
  modelMode: varchar("model_mode", { length: 100 }),
  summary: text("summary"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const mainProject = pgTable("main_project", {
  id: integer("id").primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  githubRepo: varchar("github_repo", { length: 300 }).notNull().default(""),
  githubBranch: varchar("github_branch", { length: 200 }).notNull().default(""),
  githubFolder: varchar("github_folder", { length: 300 }).notNull().default(""),
  commitSha: varchar("commit_sha", { length: 100 }).notNull().default(""),
  commitUrl: text("commit_url").notNull().default(""),
  files: jsonb("files"),
  updatedAt: timestamp("updated_at").defaultNow(),
});
