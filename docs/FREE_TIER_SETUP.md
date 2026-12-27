# DevPulse — clean free-tier deployment

This guide reflects the current application and Render Blueprint.

## Architecture

DevPulse is deployed as **one Render Free web service**. Express serves the built Vite frontend and the API from the same origin. MongoDB Atlas is external. There are no Render workers, cron jobs, Redis instances, or persistent disks in the Blueprint.

The Blueprint explicitly sets:
- `plan: free`
- `numInstances: 1`
- a health-check path
- no paid add-on resources

This prevents the Blueprint from silently choosing a paid web-service compute plan. It does not protect against unrelated workspace charges, paid resources created manually, or usage-based bandwidth/build overages.

## Required external accounts and credentials

1. **MongoDB Atlas** — create an M0 cluster and a database user. Restrict network access to the minimum practical range; do not leave broad access enabled longer than necessary.
2. **GitHub OAuth App** — create one app for local development and update its callback URL for production.
3. **Token encryption key** — generated automatically by the Render Blueprint. Locally generate one with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Never rotate it without decrypting and re-encrypting stored tokens.
4. **Groq API key** — optional. Without it, the app uses neutral fallback analysis and does not repeatedly retry a missing key.
5. **Render** — connect this repository and deploy the Blueprint.

Never commit `.env`, API keys, OAuth secrets, or database credentials.

## Local development

Use Node.js 20 or newer.

PowerShell:

```powershell
git clone https://github.com/Asad101001/devpulse.git
Set-Location devpulse
npm install
npm ci --prefix client
npm ci --prefix server
Copy-Item .env.example server/.env
```

Edit `server/.env` and provide:
- `MONGO_URI`
- `SESSION_SECRET`
- `TOKEN_ENCRYPTION_KEY` (32-byte hex key)
- `JWT_SECRET`
- `GITHUB_CLIENT_ID`
- `GITHUB_CLIENT_SECRET`
- `GITHUB_CALLBACK_URL=http://localhost:5000/api/v1/auth/github/callback`
- `CLIENT_URL=http://localhost:5173`
- optionally `GROQ_API_KEY`

Register the local callback URL in the GitHub OAuth App.

Run tests and start the app:

```powershell
npm test --prefix server
npm run dev
```

Vite runs at `http://localhost:5173`; Express runs at `http://localhost:5000`. Vite proxies `/api` to Express, so a separate `VITE_API_URL` is not needed locally.

## Render deployment

1. Create a new Render Blueprint from this repository and inspect the plan before approving it.
2. Confirm the only service is `devpulse`, type **Web Service**, compute plan **Free**, one instance.
3. Provide the prompted secret values: `MONGO_URI`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_CALLBACK_URL`, `GROQ_API_KEY`, and `CLIENT_URL`.
4. Set `CLIENT_URL` to the final Render service URL, for example `https://your-service.onrender.com`.
5. Set `GITHUB_CALLBACK_URL` to `https://your-service.onrender.com/api/v1/auth/github/callback`.
6. Update the GitHub OAuth App homepage and callback URL to match production.
7. After deployment, open `https://your-service.onrender.com/api/v1/health`. It should return HTTP 200 with `success: true`.

The Blueprint generates `JWT_SECRET`, `SESSION_SECRET`, and `TOKEN_ENCRYPTION_KEY` automatically. Back up the encryption key securely; changing it makes previously stored GitHub tokens unreadable. Keep all secrets in Render; do not copy them into Git.

## Billing guardrails

A Free compute plan does not make every Render usage category unlimited. On the Hobby workspace, outbound bandwidth and build pipeline minutes have included allowances; overages can be billed if a payment method is attached. Render documents 5 GB of included outbound bandwidth and 500 Starter-tier pipeline minutes for Hobby workspaces.

For a strict zero-dollar setup:
- Keep the service compute plan set to **Free**.
- Do not create paid workers, cron jobs, persistent disks, paid databases, or additional services.
- Keep automatic deploys disabled; deploy manually when you actually want to publish.
- Set the workspace's build-pipeline spend limit to the lowest allowed value.
- If you do not use any paid Render resources and want a hard stop rather than overage billing, do not keep a payment method attached. Render says it suspends free services or pauses new builds when included allowances are exhausted and no payment method is present.

The Blueprint cannot enforce workspace billing settings or remove a payment method. Check the Billing page after every new service/Blueprint creation.

## Free-tier workload controls

A manual sync checks at most **5 recently pushed repositories**, **10 commits per repository**, and the preceding **30 days**. Repositories and commits are processed sequentially. The database lock prevents concurrent sync requests for the same account. Failed AI analysis is marked degraded and can be retried on a later manual sync.

The dashboard polls a lightweight status endpoint every 15 seconds only while a sync is active. Ordinary dashboard refreshes do not start a sync or call the AI provider. The executive directive is generated once at the end of a sync, not on every statistics request.

Do not add uptime monitors or external pingers to a Free service: periodic inbound traffic prevents it from spinning down and consumes the shared instance-hour allowance. The 750 Free instance-hours are shared across the workspace.

## Existing database index migration

If this is a fresh MongoDB database, no migration is required.

If the old version has already stored data, run once after setting `server/.env`:

```powershell
npm run migrate:indexes --prefix server
```

This replaces the old globally unique commit/repository indexes with account-scoped unique indexes and encrypts existing plaintext GitHub tokens. Back up the database before running it.

## Restarting after a long pause

- Confirm the Render service is still on **Free** and has one instance.
- Confirm the MongoDB Atlas cluster is active and the URI is current.
- Confirm GitHub OAuth callback and homepage URLs match the Render URL.
- Confirm the Render environment variables are present.
- Trigger a manual sync after logging in again if the old GitHub token was revoked.
- Expect a cold start after inactivity; the first request can take around a minute.

Free services have ephemeral filesystems and may restart or spin down. DevPulse stores application data in MongoDB, not on the Render filesystem.
