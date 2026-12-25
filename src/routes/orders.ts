import { Router } from "express";
import { z } from "zod";
import { pool } from "../lib/db.js";
import { ApiError, route } from "../lib/http.js";
import { authenticate } from "../lib/session.js";
import { id, refreshInbox, transaction } from "../lib/market.js";

const orders = Router();
orders.use(authenticate);
orders.use((_req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  next();
});

const action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("checkout"), recipient: z.string().trim().min(1).max(100),
    address: z.string().trim().min(8).max(500) }).strict(),
  z.object({ action: z.literal("ship"), carrier: z.string().trim().min(1).max(80),
    tracking: z.string().trim().min(1).max(100) }).strict(),
  z.object({ action: z.literal("receive") }).strict(),
  z.object({ action: z.literal("record_cash") }).strict(),
]);

// Include previous wins, even if the auction closed before orders were introduced.
orders.get("/", route(async (_req, res) => {
  const { rows } = await pool.query(`
    SELECT a.id::text AS id, a.title, a.current_cents AS "amountCents",
      a.seller_id=$1 AS "isSeller", o.recipient, o.address, o.carrier, o.tracking,
      o.placed_at AS "placedAt", o.shipped_at AS "shippedAt", o.received_at AS "receivedAt",
      o.cash_recorded_at AS "cashRecordedAt"
    FROM auctions a LEFT JOIN auction_orders o ON o.auction_id=a.id
    WHERE a.leader_id IS NOT NULL AND a.end_time<=now() AND (a.seller_id=$1 OR a.leader_id=$1)
    ORDER BY (o.received_at IS NOT NULL AND o.cash_recorded_at IS NOT NULL), a.end_time DESC, a.id DESC`,
    [res.locals.user.id]);
  res.json(rows);
}));

orders.post("/:id", route(async (req, res) => {
  const actor = res.locals.user.id;
  const auctionId = id.parse(req.params.id);
  const input = action.parse(req.body);
  const recipient = await transaction(async client => {
    // Lock the auction even for the first checkout when there is no order to lock.
    const { rows: [item] } = await client.query(`
      SELECT seller_id, leader_id, title FROM auctions
      WHERE id=$1 AND end_time<=clock_timestamp() AND leader_id IS NOT NULL
      AND (seller_id=$2 OR leader_id=$2) FOR UPDATE`, [auctionId, actor]);
    if (!item) throw new ApiError(404, "Order not found");
    const seller = actor === item.seller_id;
    if (seller !== (input.action === "ship" || input.action === "record_cash")) {
      throw new ApiError(403, "Only the other party can perform this action");
    }

    let changed;
    let title;
    switch (input.action) {
      case "checkout":
        changed = await client.query(`INSERT INTO auction_orders(auction_id,recipient,address)
          VALUES($1,$2,$3) ON CONFLICT DO NOTHING`, [auctionId, input.recipient, input.address]);
        title = "Delivery details ready";
        break;
      case "ship":
        changed = await client.query(`UPDATE auction_orders SET carrier=$2, tracking=$3, shipped_at=now()
          WHERE auction_id=$1 AND shipped_at IS NULL`, [auctionId, input.carrier, input.tracking]);
        title = "Your order has shipped";
        break;
      case "receive":
        changed = await client.query(`UPDATE auction_orders SET received_at=now(), recipient=NULL, address=NULL
          WHERE auction_id=$1 AND shipped_at IS NOT NULL AND received_at IS NULL`, [auctionId]);
        title = "Buyer confirmed delivery";
        break;
      case "record_cash":
        changed = await client.query(`UPDATE auction_orders SET cash_recorded_at=now()
          WHERE auction_id=$1 AND shipped_at IS NOT NULL AND cash_recorded_at IS NULL`, [auctionId]);
        title = "Seller confirmed cash received";
        break;
    }
    if (!changed.rowCount) throw new ApiError(409, "Order status changed. Refresh your orders.");
    const other = seller ? item.leader_id : item.seller_id;
    await client.query(`INSERT INTO notifications(user_id,auction_id,type,title,message)
      VALUES ($1,$2,'order',$3,$4)`, [other, auctionId, title, item.title]);
    return other;
  });
  for (const userId of [recipient, actor]) req.app.locals.io?.to("user:" + userId).emit("orders_changed");
  refreshInbox(req.app.locals.io, recipient);
  res.json({ success: true });
}));

export default orders;
