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
