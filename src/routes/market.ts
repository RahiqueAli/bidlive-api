import { Router } from "express";
import { z } from "zod";
import { pool } from "../lib/db.js";
import { ApiError, route } from "../lib/http.js";
import { authenticate } from "../lib/session.js";
import { cents, id, placeBid, refreshInbox } from "../lib/market.js";

const router = Router();
router.use(["/auctions", "/notifications"], authenticate);
const limit = z.coerce.number().int().min(1).max(100).default(50);
const filters = z.object({
  category: z.string().trim().max(60).optional(),
  status: z.enum(["active", "upcoming", "ended"]).optional(),
  search: z.string().trim().max(120).optional(),
  limit,
  offset: z.coerce.number().int().min(0).max(1000000).default(0),
});
const listing = z.object({
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().min(1).max(3000),
  category: z.string().trim().min(1).max(60),
  condition: z.string().trim().min(1).max(40),
  images: z.array(z.string().url().max(2048).startsWith("https://")).max(6).default([]),
  startingBid: cents,
  startTime: z.string().datetime({ offset: true }).optional(),
  endTime: z.string().datetime({ offset: true }),
});

async function detail(auctionId: number) {
  const { rows } = await pool.query("SELECT * FROM auction_details WHERE id::int=$1", [auctionId]);
  if (!rows.length) throw new ApiError(404, "Auction not found");
  return rows[0];
}

router.get("/auctions", route(async (req, res) => {
  const q = filters.parse(req.query);
  const { rows } = await pool.query(`
    SELECT * FROM auction_details WHERE ($1::text IS NULL OR status=$1)
      AND ($2::text IS NULL OR category=$2)
      AND ($3::text IS NULL OR strpos(lower(title || ' ' || description),lower($3))>0)
    ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'upcoming' THEN 1 ELSE 2 END,
      CASE WHEN status='upcoming' THEN "startTime" WHEN status='active' THEN "endTime" END,
      "endTime" DESC, id::int DESC LIMIT $4 OFFSET $5`, [q.status, q.category, q.search, q.limit + 1, q.offset]);
  // Fetch one extra match to avoid a count query and an empty final page.
  const nextOffset = rows.length > q.limit ? q.offset + q.limit : null;
  res.json({ auctions: rows.slice(0, q.limit), nextOffset });
}));

router.post("/auctions", route(async (req, res) => {
  const a = listing.parse(req.body);
  if (Date.parse(a.endTime) <= Math.max(Date.now(), Date.parse(a.startTime ?? "") || 0)) {
    throw new ApiError(400, "End time must be in the future and after the start");
  }
  const { rows } = await pool.query(`
    INSERT INTO auctions(seller_id,title,description,category,condition,images,starting_cents,current_cents,start_time,end_time)
    SELECT $1,$2,$3,$4,$5,$6,$7,$7,coalesce($8::timestamptz,now()),$9::timestamptz
    WHERE $9::timestamptz>coalesce($8::timestamptz,now()) AND $9::timestamptz>now()
    RETURNING id`, [res.locals.user.id, a.title, a.description, a.category, a.condition, a.images,
      a.startingBid, a.startTime, a.endTime]);
  if (!rows.length) throw new ApiError(400, "Invalid end time");
  req.app.locals.io?.emit("auction_created");
  res.status(201).json(await detail(rows[0].id));
}));

router.get("/auctions/stats", route(async (_req, res) => {
  const { rows } = await pool.query(`SELECT category AS name, count(*)::int AS count,
    count(*) FILTER (WHERE status='active')::int AS active FROM auction_details GROUP BY category ORDER BY category`);
  res.json({
    totalAuctions: rows.reduce((n, row) => n + row.count, 0),
    activeAuctions: rows.reduce((n, row) => n + row.active, 0),
    categories: rows.map(({ name, count }) => ({ name, count })),
  });
}));

router.get("/auctions/wishlist", route(async (_req, res) => {
  const { rows } = await pool.query(`SELECT a.* FROM auction_details a JOIN wishlist w ON a.id::int=w.auction_id
    WHERE w.user_id=$1 ORDER BY w.created_at DESC`, [res.locals.user.id]);
  res.json(rows);
}));

router.post("/auctions/wishlist", route(async (req, res) => {
  const auctionId = id.parse(req.body?.auctionId);
  await detail(auctionId);
  await pool.query("INSERT INTO wishlist(user_id,auction_id) VALUES($1,$2) ON CONFLICT DO NOTHING",
    [res.locals.user.id, auctionId]);
  res.json({ success: true });
}));

router.delete("/auctions/wishlist/:id", route(async (req, res) => {
  await pool.query("DELETE FROM wishlist WHERE user_id=$1 AND auction_id=$2",
    [res.locals.user.id, id.parse(req.params.id)]);
  res.json({ success: true });
}));

router.get("/auctions/:id", route(async (req, res) => {
  res.json(await detail(id.parse(req.params.id)));
}));

router.get("/auctions/:id/bids", route(async (req, res) => {
  const auctionId = id.parse(req.params.id);
  await detail(auctionId);
  const { rows } = await pool.query(`SELECT b.id::text, b.auction_id::text AS "auctionId",
    b.user_id AS "userId", u.name AS "userName", b.amount_cents / 100.0::float8 AS amount,
    b.created_at AS "createdAt" FROM bids b JOIN users u ON b.user_id=u.id
    WHERE auction_id=$1 ORDER BY amount_cents DESC LIMIT $2`, [auctionId, limit.parse(req.query.limit)]);
  res.json(rows);
}));

router.post("/auctions/:id/bids", route(async (req, res) => {
  const bid = await placeBid(req.app.locals.io, id.parse(req.params.id),
    res.locals.user, cents.parse(req.body?.amount));
  res.status(201).json(bid);
}));

router.get("/notifications", route(async (_req, res) => {
  const { rows } = await pool.query(`SELECT id::text, user_id AS "userId", auction_id::text AS "auctionId",
    type, title, message, read, created_at AS "createdAt" FROM notifications
    WHERE user_id=$1 ORDER BY read, notifications.id DESC LIMIT 100`, [res.locals.user.id]);
  res.json(rows);
}));

router.post(["/notifications/read-all", "/notifications/:id/read"], route(async (req, res) => {
  const noticeId = req.params.id === undefined ? null : id.parse(req.params.id);
  const result = await pool.query(`UPDATE notifications SET read=true
    WHERE user_id=$1 AND ($2::int IS NULL OR id=$2)`, [res.locals.user.id, noticeId]);
  if (noticeId && !result.rowCount) throw new ApiError(404, "Notification not found");
  refreshInbox(req.app.locals.io, res.locals.user.id);
  res.json({ success: true });
}));

export default router;
