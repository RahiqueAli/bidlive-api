import { randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";

const secret = () => randomBytes(32).toString("hex");
try {
  await writeFile(".env.bidlive",
    `BIDLIVE_DB_PASSWORD=${secret()}\nBIDLIVE_SESSION_SECRET=${secret()}\n`,
    { flag: "wx", mode: 0o600 });
  console.log("Created local credentials in .env.bidlive. Keep this file private.");
} catch (error) {
  if (error.code !== "EEXIST") throw error;
  console.log("Reusing .env.bidlive without changing your local credentials.");
}
