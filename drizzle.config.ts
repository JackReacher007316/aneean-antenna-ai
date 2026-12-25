import { defineConfig } from "drizzle-kit";
import { config } from "dotenv";

config({ path: ".env" });
config({ path: ".env.local" });

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dbCredentials: {
    // Aligned with .env.example — only needed when you actually use the DB.
    url:
      process.env.DATABASE_URL ??
      "postgresql://postgres:postgres@localhost:5432/aneean_db",
  },
});
