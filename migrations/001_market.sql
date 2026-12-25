-- Additive for installations that already have the original Drizzle users table.
BEGIN;
SELECT pg_advisory_xact_lock(17240603);
CREATE TABLE IF NOT EXISTS users (
  id serial PRIMARY KEY, name text NOT NULL, email text NOT NULL UNIQUE,
  password_hash text NOT NULL, created_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS auctions (
  id serial PRIMARY KEY,
  seller_id integer NOT NULL REFERENCES users,
  title text NOT NULL,
  description text NOT NULL,
  category text NOT NULL,
  condition text NOT NULL,
  images text[] NOT NULL DEFAULT '{}',
  starting_cents integer NOT NULL CHECK (starting_cents >= 0),
  current_cents integer NOT NULL CHECK (current_cents >= starting_cents),
  leader_id integer REFERENCES users,
  bid_count integer NOT NULL DEFAULT 0,
  start_time timestamptz NOT NULL, end_time timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  CHECK (end_time > start_time),
  CHECK (leader_id <> seller_id)
);
CREATE INDEX IF NOT EXISTS auctions_open_end ON auctions(end_time) WHERE closed_at IS NULL;
CREATE INDEX IF NOT EXISTS auctions_winner ON auctions(leader_id,end_time);
CREATE TABLE IF NOT EXISTS bids (
  id serial PRIMARY KEY, auction_id integer NOT NULL REFERENCES auctions,
  user_id integer NOT NULL REFERENCES users, amount_cents integer NOT NULL CHECK(amount_cents > 0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(auction_id,amount_cents)
);
CREATE INDEX IF NOT EXISTS bids_by_user ON bids(user_id);
CREATE TABLE IF NOT EXISTS wishlist (
  user_id integer NOT NULL REFERENCES users, auction_id integer NOT NULL REFERENCES auctions,
  created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(user_id,auction_id)
);
CREATE TABLE IF NOT EXISTS notifications (
  id serial PRIMARY KEY, user_id integer NOT NULL REFERENCES users,
  auction_id integer NOT NULL REFERENCES auctions, type text NOT NULL,
  title text NOT NULL, message text NOT NULL, read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS notifications_inbox ON notifications(user_id,id DESC);
CREATE UNIQUE INDEX IF NOT EXISTS one_ending_notice ON notifications(user_id,auction_id)
  WHERE type='auction_ending';

CREATE OR REPLACE VIEW auction_details AS
SELECT a.id::text AS id, a.title, a.description, a.images, a.category, a.condition,
  a.starting_cents / 100.0::float8 AS "startingBid", a.current_cents / 100.0::float8 AS "currentBid",
  a.bid_count AS "bidCount", a.leader_id AS "highestBidderId", l.name AS "highestBidderName",
  a.seller_id AS "sellerId", s.name AS "sellerName", a.start_time AS "startTime",
  a.end_time AS "endTime", a.created_at AS "createdAt",
  CASE WHEN a.end_time <= now() THEN 'ended' WHEN a.start_time > now() THEN 'upcoming'
    ELSE 'active' END AS status
FROM auctions a JOIN users s ON s.id=a.seller_id LEFT JOIN users l ON l.id=a.leader_id;
COMMIT;
