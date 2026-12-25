BEGIN;
SELECT pg_advisory_xact_lock(17240603);

-- An auction with a winning bid is the source of truth for both parties and price.
-- No checkout row exists until the winner supplies a delivery address.
CREATE TABLE IF NOT EXISTS auction_orders (
  auction_id integer PRIMARY KEY REFERENCES auctions,
  recipient text,
  address text,
  placed_at timestamptz NOT NULL DEFAULT now(),
  carrier text,
  tracking text,
  shipped_at timestamptz,
  received_at timestamptz,
  cash_recorded_at timestamptz,
  CHECK ((shipped_at IS NULL AND carrier IS NULL AND tracking IS NULL)
      OR (shipped_at IS NOT NULL AND carrier IS NOT NULL AND tracking IS NOT NULL)),
  CHECK ((received_at IS NULL AND recipient IS NOT NULL AND address IS NOT NULL)
      OR (received_at IS NOT NULL AND shipped_at IS NOT NULL AND recipient IS NULL AND address IS NULL)),
  CHECK (cash_recorded_at IS NULL OR shipped_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS auctions_seller_end ON auctions(seller_id, end_time DESC);
COMMIT;
