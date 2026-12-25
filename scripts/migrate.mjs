import { readFile } from "node:fs/promises";
import pg from "pg";

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL must be set.");
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  await client.query(await readFile(new URL("../migrations/001_market.sql", import.meta.url), "utf8"));
  console.log("BidLive tables are ready.");
} finally {
  await client.end();
}
