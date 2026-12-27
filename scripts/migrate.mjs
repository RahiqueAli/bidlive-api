import { migrate } from "./migrations.mjs";
import pg from "pg";

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL must be set.");
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  await migrate(client);
  console.log("BidLive tables are ready.");
} finally {
  await client.end();
}
