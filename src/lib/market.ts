import type { PoolClient } from "pg";
import type { Server } from "socket.io";
import { z } from "zod";
import { pool } from "./db.js";
import { ApiError } from "./http.js";

export const id = z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(z.number().max(2147483647));
// Store whole cents, never add floating point dollar values.
export const cents = z.number().finite().min(0).max(20000000)
  .refine(n => Math.round(n * 100) / 100 === n)
  .transform(n => Math.round(n * 100));

export async function transaction<T>(work: (client: PoolClient) => Promise<T>) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const value = await work(client);
    await client.query("COMMIT");
    return value;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export function refreshInbox(io: Server | undefined, userId: number) {
  io?.to("user:" + userId).emit("notifications_changed");
}

export async function placeBid(io: Server | undefined, auctionId: number,
  bidder: { id: number; name: string }, amount: number) {
  const { item, bid } = await transaction(async client => {
    // Serialize competing bids. Check the wall clock after waiting for the lock.
    const { rows: [item] } = await client.query(
      "SELECT * FROM auctions WHERE id=$1 FOR UPDATE", [auctionId]);
    if (!item) throw new ApiError(404, "Auction not found");
    if (item.seller_id === bidder.id) throw new ApiError(403, "You cannot bid on your own listing");
    if (amount < item.current_cents + 100) throw new ApiError(409, "Increase the current bid by at least $1");
    const updated = await client.query(`
      UPDATE auctions SET current_cents=$2, leader_id=$3, bid_count=bid_count+1
      WHERE id=$1 AND closed_at IS NULL AND start_time<=clock_timestamp() AND end_time>clock_timestamp()`,
      [auctionId, amount, bidder.id]);
    if (!updated.rowCount) throw new ApiError(409, "Auction is not active");
    const { rows: [bid] } = await client.query(`
      INSERT INTO bids(auction_id,user_id,amount_cents) VALUES($1,$2,$3)
      RETURNING id::text, auction_id::text AS "auctionId", user_id AS "userId",
        amount_cents / 100.0::float8 AS amount, created_at AS "createdAt"`, [auctionId, bidder.id, amount]);
    if (item.leader_id && item.leader_id !== bidder.id) {
      await client.query(`INSERT INTO notifications(user_id,auction_id,type,title,message)
        VALUES ($1,$2,'outbid','You were outbid',$3)`,
        [item.leader_id, auctionId, item.title + " now has a bid of $" + (amount / 100).toFixed(2)]);
    }
    return { item, bid: { ...bid, userName: bidder.name } };
  });

  // A rolled-back transaction must never reach a connected client.
  io?.emit("bid_updated", { auctionId: String(auctionId), currentBid: bid.amount,
    highestBidderId: bidder.id, highestBidderName: bidder.name, bidCount: item.bid_count + 1 });
  if (item.leader_id && item.leader_id !== bidder.id) refreshInbox(io, item.leader_id);
  return bid;
}

// A durable close marker and a unique warning per watcher make retries safe.
export async function settleAuctions(io?: Server) {
  const { closed, alerts } = await transaction(async client => {
    const { rows: closed } = await client.query(`
      UPDATE auctions SET closed_at=now() WHERE closed_at IS NULL AND end_time<=now()
      RETURNING id, title, leader_id, seller_id, current_cents`);
    const { rows: alerts } = await client.query(`
      INSERT INTO notifications(user_id,auction_id,type,title,message)
      SELECT w.user_id,a.id,'auction_ending','Ending soon',a.title || ' closes in less than five minutes.'
      FROM wishlist w JOIN auctions a ON w.auction_id=a.id
      WHERE a.start_time<=now() AND a.end_time>now() AND a.end_time<=now()+interval '5 minutes'
      ON CONFLICT DO NOTHING RETURNING user_id`);
    for (const a of closed) {
      const price = "$" + (a.current_cents / 100).toFixed(2);
      if (a.leader_id) {
        await client.query(`INSERT INTO notifications(user_id,auction_id,type,title,message)
          VALUES ($1,$2,'auction_won','You won the auction',$3)`, [a.leader_id, a.id, a.title + " · " + price]);
      }
      await client.query(`INSERT INTO notifications(user_id,auction_id,type,title,message)
        VALUES ($1,$2,'general','Your auction ended',$3)`,
        [a.seller_id, a.id, a.title + (a.leader_id ? " closed at " + price : " ended without bids")]);
    }
    return { closed, alerts };
  });
  for (const a of closed) {
    io?.emit("auction_ended", { auctionId: String(a.id), winnerId: a.leader_id, finalBid: a.current_cents / 100 });
    if (a.leader_id) refreshInbox(io, a.leader_id);
    refreshInbox(io, a.seller_id);
  }
  for (const row of alerts) refreshInbox(io, row.user_id);
}
