# BidLive API

The Express server starts in `src/index.ts` and serves routes under `/api`.

## Run locally

Install Node.js and npm, then run `npm ci` from the repository root.
Set `DATABASE_URL` to your development PostgreSQL connection string and
`SESSION_SECRET` to a private signing key. Keep both values out of Git.

For example, in PowerShell, replace the database placeholder before running
these commands. The generated key lasts for the current shell session.

```powershell
$env:DATABASE_URL = "postgresql://user:password@localhost:5432/bidlive"
$env:SESSION_SECRET = node -p "require('node:crypto').randomBytes(32).toString('hex')"
npm run dev
```

`npm run dev` builds and starts the server. Rerun it after editing the source.
To run an existing build, use `npm start`.

## Check the server

Open [the health endpoint](http://localhost:10000/api/healthz) in a browser.
If you set `PORT`, replace `10000` with that value.

```json
{"status":"ok"}
```

This response confirms that Express is serving requests. The health route
does not query PostgreSQL, so it cannot confirm database connectivity.
