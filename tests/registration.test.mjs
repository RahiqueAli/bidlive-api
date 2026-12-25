import { migrate } from "../scripts/migrations.mjs";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import jwt from "jsonwebtoken";

const url = process.env.TEST_DATABASE_URL;

// Use a disposable PostgreSQL database with CREATE SCHEMA privileges.
test("simultaneous registrations create one account and return one conflict", {
  skip: url ? false : "Set TEST_DATABASE_URL to run the PostgreSQL test",
  timeout: 15000,
}, async (t) => {
  const schema = "bidlive_test_" + randomBytes(10).toString("hex");
  const connection = new URL(url);
  connection.searchParams.set("options", `-c search_path=${schema}`);
  process.env.DATABASE_URL = connection.href;
  process.env.SESSION_SECRET = randomBytes(32).toString("hex");
  process.env.NODE_ENV = "production";
  process.env.LOG_LEVEL = "silent";

  const { db } = await import("../dist/testing/lib/db.js");
  const pool = db.$client;
  const { default: app } = await import("../dist/testing/app.js");
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  let created = false;
  t.after(async () => {
    server.close();
    server.closeAllConnections();
    try {
      if (created) await pool.query(`DROP SCHEMA ${schema} CASCADE`);
    } finally {
      await pool.end();
    }
  });

  await pool.query(`CREATE SCHEMA ${schema}`);
  created = true;
  const result = await pool.query("SELECT current_schema() AS name");
  assert.equal(result.rows[0].name, schema);
  const ready = () => fetch(`http://127.0.0.1:${server.address().port}/api/readyz`);
  assert.equal((await ready()).status, 503);
  await migrate(pool);

  assert.equal((await ready()).status, 200);

  const base = `http://127.0.0.1:${server.address().port}/api/auth`;
  const name = "Test Bidder";
  const email = "test@example.invalid";
  const password = randomBytes(18).toString("hex");
  const post = (path, data) => fetch(base + path, {
    method: "POST",
    signal: AbortSignal.timeout(10000),
    headers: { "content-type": "application/json" },
    body: JSON.stringify(data),
  });
  const register = () => post("/register", { name, email, password });

  // Let both requests finish any reads before either insert can succeed.
  const gate = await pool.connect();
  let pending;
  try {
    await gate.query("BEGIN");
    await gate.query("LOCK TABLE users IN SHARE MODE");
    pending = Promise.all([register(), register()]);
    const deadline = Date.now() + 8000;
    while (true) {
      const { rows } = await gate.query(`SELECT count(*)::int AS waiting
        FROM pg_locks WHERE relation = 'users'::regclass
        AND mode = 'RowExclusiveLock' AND NOT granted`);
      if (rows[0].waiting === 2) break;
      assert.ok(Date.now() < deadline, "both inserts should be waiting");
      await delay(20);
    }
  } finally {
    try {
      await gate.query("ROLLBACK");
    } finally {
      gate.release();
    }
  }
  const responses = await pending;
  const [success, conflict] = responses.sort((a, b) => a.status - b.status);
  assert.equal(success.status, 201);
  assert.equal(conflict.status, 409);
  assert.deepEqual(await conflict.json(), { message: "Email already in use" });

  const { user, token } = await success.json();
  const users = await pool.query("SELECT id, name, email FROM users");
  assert.deepEqual(users.rows, [user]);
  assert.equal(user.email, email);
  assert.equal(user.name, name);

  const login = await post("/login", { email, password });
  assert.equal(login.status, 200);
  const stringToken = jwt.sign({ sub: String(user.id) }, process.env.SESSION_SECRET, { expiresIn: "1h" });
  for (const bearer of [token, (await login.json()).token, stringToken]) {
    const profile = await fetch(base + "/me", {
      headers: { authorization: `Bearer ${bearer}` },
      signal: AbortSignal.timeout(3000),
    });
    assert.equal(profile.status, 200);
    const { createdAt, totalBids, auctionsWon, ...identity } = await profile.json();
    assert.deepEqual(identity, user);
    assert.equal(totalBids, 0);
    assert.equal(auctionsWon, 0);
    assert.ok(createdAt);
  }
});
