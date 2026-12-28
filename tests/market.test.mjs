import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { migrate } from "../scripts/migrations.mjs";
import { createServer } from "node:http";
import { test } from "node:test";
import { io } from "socket.io-client";

const url = process.env.TEST_DATABASE_URL;

test("auction lifecycle with competing bidders, private alerts and live updates", {
  skip: url ? false : "Set TEST_DATABASE_URL to run the PostgreSQL test",
  timeout: 20000,
}, async t => {
  const schema = "market_test_" + randomBytes(10).toString("hex");
  const connection = new URL(url);
  connection.searchParams.set("options", `-c search_path=${schema}`);
  process.env.DATABASE_URL = connection.href;
  process.env.SESSION_SECRET = randomBytes(32).toString("hex");
  process.env.NODE_ENV = "production";
  process.env.LOG_LEVEL = "silent";

  const { pool } = await import("../dist/testing/lib/db.js");
  const { default: app } = await import("../dist/testing/app.js");
  const { attachRealtime } = await import("../dist/testing/lib/realtime.js");
  const { settleAuctions } = await import("../dist/testing/lib/market.js");
  const server = createServer(app);
  const sockets = [];
  await pool.query(`CREATE SCHEMA ${schema}`);
  t.after(async () => {
    for (const socket of sockets) socket.close();
    await app.locals.io?.close();
    try {
      await pool.query(`DROP SCHEMA ${schema} CASCADE`);
    } finally {
      await pool.end();
    }
  });
  assert.equal((await pool.query("SELECT current_schema() AS name")).rows[0].name, schema);
  await migrate(pool);
  await migrate(pool);
  app.locals.io = attachRealtime(server);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}`;

  async function request(account, path, body, expected = 200, method = body ? "POST" : "GET") {
    const response = await fetch(base + "/api" + path, {
      method, body: JSON.stringify(body), signal: AbortSignal.timeout(5000),
      headers: { "content-type": "application/json", authorization: "Bearer " + account?.token },
    });
    const result = await response.json();
    if (expected) assert.equal(response.status, expected, method + " " + path + " " + (result.message ?? ""));
    return expected ? result : response.status;
  }

  await request(null, "/auctions", undefined, 401);
  const [seller, a, b] = await Promise.all(["Seller", "First", "Second"].map(name =>
    request(null, "/auth/register", {
      name, email: name + "@example.test", password: randomBytes(16).toString("hex"),
    }, 201)));
  const connect = token => {
    const socket = io(base, { path: "/api/socket.io", transports: ["websocket"],
      auth: { token }, reconnection: false, forceNew: true });
    sockets.push(socket);
    return socket;
  };
  const event = (socket, name) => once(socket, name, { signal: AbortSignal.timeout(4000) });
  await event(connect("invalid"), "connect_error");
  const observer = connect(seller.token);
  await event(observer, "connect");

  const future = seconds => new Date(Date.now() + seconds * 1000).toISOString();
  const item = { title: "Vintage Camera", description: "Film", category: "Cameras",
    condition: "Used", startingBid: 20.25, endTime: future(3600) };
  await request(seller, "/auctions", { ...item, endTime: future(-60) }, 400);
  const { id } = await request(seller, "/auctions", item, 201);
  const upcoming = await request(seller, "/auctions", { ...item, startTime: future(600) }, 201);
  const path = "/auctions/" + id;
  const bid = path + "/bids";
  const orders = "/orders";
  const order = orders + "/" + id;
  const checkout = { action: "checkout", recipient: "Test Buyer", address: "1 Example Street, Test City" };
  await request(a, order, checkout, 404);
  const list = await request(a, "/auctions?search=film&status=active&category=Cameras");
  assert.deepEqual(list.auctions.map(x => x.id), [id]);
  assert.equal((await request(a, "/auctions/stats")).activeAuctions, 1);
  await t.test("pages retain filters and stop on an exact page boundary", async () => {
    const base = "/auctions?search=film&category=Cameras&limit=1";
    const firstPage = await request(a, base);
    assert.deepEqual(firstPage.auctions.map(row => row.id), [id]);
    assert.equal(firstPage.nextOffset, 1);
    const secondPage = await request(a, base + "&offset=" + firstPage.nextOffset);
    assert.deepEqual(secondPage.auctions.map(row => row.id), [upcoming.id]);
    assert.equal(secondPage.nextOffset, null);
    assert.equal((await request(a, base + "&status=active")).nextOffset, null);
    assert.deepEqual(await request(a, base + "&offset=2"), { auctions: [], nextOffset: null });
    await request(a, base + "&offset=-1", undefined, 400);
  });
  await request(a, "/auctions/" + upcoming.id + "/bids", { amount: 30 }, 409);
  await request(seller, bid, { amount: 30 }, 403);
  await request(a, bid, { amount: 21.24 }, 409);
  await request(a, bid, { amount: 22.123 }, 400);

  const broadcast = event(observer, "bid_updated");
  const statuses = await Promise.all([a, b].map(user => request(user, bid, { amount: 21.25 }, null)));
  assert.deepEqual(statuses.sort(), [201, 409]);
  const [update] = await broadcast;
  assert.equal(update.currentBid, 21.25);
  assert.equal(update.bidCount, 1);
  const [first, winner] = update.highestBidderId === a.user.id ? [a, b] : [b, a];
  const inbox = connect(first.token);
  await event(inbox, "connect");
  const alert = event(inbox, "notifications_changed");
  await request(winner, bid, { amount: 23 }, 201);
  await alert;
  assert.equal((await request(seller, path)).bidCount, 2);
  assert.deepEqual((await request(first, bid)).map(x => x.amount), [23, 21.25]);
  const notices = "/notifications";
  const [notice] = await request(first, notices);
  assert.equal(notice.type, "outbid");
  assert.deepEqual(await request(winner, notices), []);
  const read = notices + "/" + notice.id + "/read";
  await request(winner, read, {}, 404);
  assert.equal((await request(first, notices))[0].read, false);
  await request(first, read, {});
  assert.equal((await request(first, notices))[0].read, true);

  const saved = "/auctions/wishlist";
  await request(first, saved, { auctionId: id });
  await request(first, saved, { auctionId: id });
  assert.equal((await request(first, saved)).length, 1);
  assert.deepEqual(await request(winner, saved), []);
  await pool.query("UPDATE auctions SET end_time=now()+interval '2 minutes' WHERE id=$1", [id]);
  await settleAuctions();
  await settleAuctions();
  assert.deepEqual((await request(first, notices)).map(n => n.type), ["auction_ending", "outbid"]);
  await request(first, notices + "/read-all", {});
  assert.ok((await request(first, notices)).every(n => n.read));
  await request(first, saved + "/" + id, undefined, 200, "DELETE");
  assert.deepEqual(await request(first, saved), []);

  await pool.query(`UPDATE auctions SET start_time=now()-interval '2 hours',
    end_time=now()-interval '1 hour' WHERE id=$1`, [id]);
  await request(first, bid, { amount: 25 }, 409);
  await settleAuctions();
  await settleAuctions();
  assert.equal((await request(first, path)).status, "ended");
  assert.deepEqual((await request(winner, notices)).map(n => n.type), ["auction_won"]);
  assert.equal((await request(seller, notices)).length, 1);
  await request(winner, "/auth/me", { name: "Winner" }, 200, "PATCH");
  const profile = await request(winner, "/auth/me");
  assert.equal(profile.name, "Winner");
  assert.equal(profile.auctionsWon, 1);
  assert.equal(profile.totalBids, 1);

  await t.test("only the winner and seller can complete a cash-on-delivery order", async () => {
    const ship = { action: "ship", carrier: "Example Courier", tracking: "TEST-01" };
    const receive = { action: "receive" };
    const cash = { action: "record_cash" };
    await request(null, orders, undefined, 401);
    assert.deepEqual(await request(first, orders), []);
    await request(first, order, checkout, 404);
    await request(seller, order, checkout, 403);
    await request(winner, order, ship, 403);
    await request(winner, order, { ...checkout, amountCents: 1 }, 400);
    await request(winner, order, { ...checkout, address: "  " }, 400);
    await request(seller, order, ship, 409);
    const update = event(observer, "orders_changed");
    const outcomes = await Promise.all([1, 2].map(() => request(winner, order, checkout, null)));
    assert.deepEqual(outcomes.sort(), [200, 409]);
    await update;
    const [sale] = await request(seller, orders);
    assert.equal(sale.amountCents, 2300);
    assert.equal(sale.address, checkout.address);
    assert.equal(sale.isSeller, true);
    assert.deepEqual(await request(first, orders), []);
    assert.ok(!JSON.stringify(await request(first, path)).includes(checkout.address));
    assert.ok(!JSON.stringify(await request(seller, notices)).includes(checkout.address));
    await request(winner, order, receive, 409);
    await request(seller, order, cash, 409);
    await request(seller, order, ship);
    await request(seller, order, ship, 409);
    assert.equal((await request(winner, orders))[0].tracking, ship.tracking);
    await request(seller, order, receive, 403);
    await request(winner, order, cash, 403);
    await request(winner, order, receive);
    await request(winner, order, receive, 409);
    const [delivered] = await request(seller, orders);
    assert.equal(delivered.recipient, null);
    assert.equal(delivered.address, null);
    assert.ok(delivered.receivedAt);
    assert.equal(delivered.cashRecordedAt, null);
    await request(seller, order, cash);
    await request(seller, order, cash, 409);
    assert.ok((await request(winner, orders))[0].cashRecordedAt);
    assert.equal((await request(seller, notices)).filter(n => n.type === "order").length, 2);
  });
});
