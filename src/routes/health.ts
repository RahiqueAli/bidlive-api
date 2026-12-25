import { Router } from "express";
import { pool } from "../lib/db.js";
import { route } from "../lib/http.js";

const router = Router();

router.get("/healthz", (_req, res) => {
  res.json({ status: "ok" });
});

// Check the actual tables, columns and view without reading any account data.
router.get("/readyz", route(async (_req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    await pool.query(`SELECT u.password_hash, a.closed_at, d."currentBid", b.amount_cents,
        w.auction_id, n.read, o.cash_recorded_at
      FROM users u, auctions a, auction_details d, bids b, wishlist w, notifications n, auction_orders o
      LIMIT 0`);
    res.json({ status: "ready" });
  } catch {
    res.status(503).json({ status: "unavailable" });
  }
}));

export default router;
