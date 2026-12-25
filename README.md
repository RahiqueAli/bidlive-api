# BidLive API

The Express server starts in `src/index.ts` and serves routes under `/api`.

## Run locally

Install Node.js 22 or 24 and npm, then run `npm ci` from the repository root.
Set `DATABASE_URL` to your development PostgreSQL connection string and
`SESSION_SECRET` to a private signing key. Keep both values out of Git.

For example, in PowerShell, replace the database placeholder before running
these commands. The generated key lasts for the current shell session.

```powershell
$env:DATABASE_URL = "postgresql://user:password@localhost:5432/bidlive"
$env:SESSION_SECRET = node -p "require('node:crypto').randomBytes(32).toString('hex')"
npm run db:migrate
npm run build:web
npm run dev
```

`npm run dev` builds and starts the server. Rerun it after editing the source.
To run an existing build, use `npm start`.

## Try a live auction

Open [BidLive](http://localhost:10000) and register a seller. Select **List an item**,
enter a title, description, category, starting price and duration, then publish.
Open a private window and register a different account. Save the listing with
the heart button or place a bid at least $1 above the current price. Keep the
seller window open to see the bid arrive. The highest bidder wins at closing.
Alerts appear in the app. BidLive does not collect payments or arrange shipping.

The web build uses the same origin as the API by default. For separate development
servers, run `npm run web` or `npm run mobile` in another terminal. For a phone,
set `EXPO_PUBLIC_API_URL` to the computer's reachable API origin before starting
Expo. Use the scheme and port without an `/api` suffix. Never put secrets in
`EXPO_PUBLIC_*` variables.

## Deploy and test

Run `npm run db:migrate` once per database before enabling auctions. It adds the
tables, indexes and view in [001_market.sql](migrations/001_market.sql) and retains
existing users. Startup never runs the migration. Keep `SESSION_SECRET` stable.
Run `npm run build` and optionally `npm run build:web` with development dependencies
installed. Run `npm start` in the repository root. Forward WebSocket upgrades at
`/api/socket.io`. Live events use a single server process. The server checks
deadlines every three seconds and catches up on restart.

Run `npm run typecheck` and `npm run check:client` to check both TypeScript projects.
Set `TEST_DATABASE_URL` to a disposable PostgreSQL database before running
`npm test`. Integration tests create and drop isolated schemas. They skip when
this variable is absent.

## Check the server

Open [the health endpoint](http://localhost:10000/api/healthz) in a browser.
If you set `PORT`, replace `10000` with that value.

```json
{"status":"ok"}
```

This response confirms that Express is serving requests. The health route
does not query PostgreSQL, so it cannot confirm database connectivity.
