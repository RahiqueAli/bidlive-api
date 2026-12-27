# BidLive API

The Express server starts in `src/index.ts` and serves routes under `/api`.

## Run locally with Docker Compose

Install Node.js 22 or 24 and Docker Compose v2. From the repository root run

```sh
node scripts/setup-local.mjs
docker compose --env-file .env.bidlive up --build
```

Open [BidLive](http://localhost:10000) after the build finishes. Compose starts a
private PostgreSQL database, runs both migrations against it and serves the app
on the loopback interface. Keep the generated `.env.bidlive` file private and
reuse it with the same database volume. Stop with
`docker compose --env-file .env.bidlive down`. Data persists between runs.

## Run with an existing development database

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
Alerts appear in the app.

## Complete an order

Open **Profile → Orders and sales** or use **View order** on a won or sold listing.
Only the winner and seller can access their order. The winning bid is the full
cash-on-delivery amount. Sellers should include delivery costs in their opening price.

1. The winner enters a recipient and delivery address and confirms checkout.
2. The seller arranges shipment separately, then enters the carrier and tracking number.
3. The buyer confirms receipt. BidLive clears the recipient and address from the order.
4. The seller records cash received after collecting it. Once both parties confirm,
   the order shows **Complete**.

The app records these manual confirmations. It does not charge cards, transfer money,
buy shipping labels or verify delivery with carriers. Use test addresses for demos.
Use HTTPS for a hosted installation.


The web build uses the same origin as the API by default. For separate development
servers, run `npm run web` or `npm run mobile` in another terminal. For a phone,
set `EXPO_PUBLIC_API_URL` to the computer's reachable API origin before starting
Expo. Use the scheme and port without an `/api` suffix. Never put secrets in
`EXPO_PUBLIC_*` variables.

## Deploy and test

Run `npm run db:migrate` before enabling orders, including on installations with
[auction tables](migrations/001_market.sql) already present. It applies both migrations,
including the [order table](migrations/002_orders.sql), and retains existing users.
Only the local Compose command migrates on startup. Keep `SESSION_SECRET` stable.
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

## Verify the database

Use [the readiness check](http://localhost:10000/api/readyz) after migration.
It returns HTTP 200 when the API can query the required schema and HTTP 503
when the database is unreachable or the schema is incomplete. Keep
`/api/healthz` for checking the server process independently.

## Sign in and fetch your profile

Use a development database with the users table already in place. In a second
PowerShell window, enter the email and password of an existing test account
when prompted. The token stays in the session variable and is sent as a
Bearer token on the profile request.

```powershell
$base = "http://localhost:10000/api/auth"
$account = Get-Credential -Message "Use your test email as the username"
$body = @{
  email = $account.UserName
  password = $account.GetNetworkCredential().Password
} | ConvertTo-Json
$session = Invoke-RestMethod -Method Post -Uri "$base/login" -ContentType "application/json" -Body $body
Invoke-RestMethod -Uri "$base/me" -Headers @{ Authorization = "Bearer $($session.token)" }
```

To create a test account first, send a JSON object to `POST /api/auth/register`
with a nonempty `name`, a valid `email` and a `password` of at least six characters.
A successful registration returns HTTP 201 with a user and token. HTTP 409
means the email is already registered.

If login returns HTTP 401, check your credentials. If the profile request
returns HTTP 401, sign in again and use the new token. Tokens expire after 30 days.
