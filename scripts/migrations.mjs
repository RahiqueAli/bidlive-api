import { readFile } from "node:fs/promises";

export async function migrate(client) {
  for (const file of ["001_market.sql", "002_orders.sql"]) {
    const sql = await readFile(new URL("../migrations/" + file, import.meta.url), "utf8");
    await client.query(sql);
  }
}
