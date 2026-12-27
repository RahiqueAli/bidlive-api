import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { after, test } from "node:test";
import jwt from "jsonwebtoken";

// These requests must finish without connecting to a database.
process.env.DATABASE_URL = "postgresql://127.0.0.1:1/unused";
process.env.SESSION_SECRET = randomBytes(32).toString("hex");
process.env.NODE_ENV = "production";
process.env.LOG_LEVEL = "silent";

const { default: app } = await import("../dist/testing/app.js");
const server = app.listen(0, "127.0.0.1");
await once(server, "listening");
after(() => server.close());
const api = `http://127.0.0.1:${server.address().port}/api`;

test("health check works without PostgreSQL", async () => {
  const response = await fetch(`${api}/healthz`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "ok" });
});

test("profile requires a bearer token", async () => {
  const response = await fetch(`${api}/auth/me`);
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { message: "Not authenticated" });
});

test("profile rejects unusable user IDs before querying Postgres", async () => {
  for (const sub of [undefined, null, false, 0, -1, 1.5, 2147483648, "", "1e2", "abc"]) {
    const token = jwt.sign({ sub }, process.env.SESSION_SECRET, { expiresIn: "1h" });
    const response = await fetch(`${api}/auth/me`, {
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(response.status, 401, `subject: ${sub}`);
    assert.deepEqual(await response.json(), { message: "Invalid or expired token" });
  }
});

test("readiness reports unavailability without exposing database details", async () => {
  const response = await fetch(api + "/readyz");
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { status: "unavailable" });
});
