# DevPulse — Architecture

## Deployment shape

DevPulse runs as one Render **Free web service**. Express serves the built Vite client and the API from the same origin. MongoDB Atlas stores user, repository, and commit records.

There is no Render worker, cron service, Redis instance, persistent disk, or separate frontend service in the deployment Blueprint.

## Request and synchronization flow

1. A user signs in through GitHub OAuth.
2. The backend stores the GitHub access token on the user record. The token field is excluded from normal Mongoose queries and is selected explicitly only for synchronization. It is encrypted at rest with AES-256-GCM and excluded from normal Mongoose queries. The encryption key is a required secret and must be backed up; rotating it without re-encryption makes stored tokens unreadable.
3. A user manually requests a sync. Dashboard statistics reads never trigger synchronization.
4. A database-backed per-user lock prevents duplicate syncs. A stale lock can be reclaimed after 15 minutes.
5. Each sync checks at most 5 recently pushed repositories, 10 commits per repository, and the preceding 30 days. Repositories and commits are processed sequentially.
6. New commit messages are optionally analyzed by Groq. If Groq is unavailable, neutral degraded results are stored and can be retried during a later manual sync.
7. The executive directive is generated once at the end of a sync and cached on the user record. Statistics requests do not call the AI provider.
8. While a sync is active, the dashboard polls a lightweight status endpoint every 15 seconds, with a five-minute polling cap.

## Reliability boundaries

The sync currently runs in the web process; it is not a durable background job. A Render restart can interrupt an in-progress sync. The lock's stale timeout lets the user retry safely, and already-completed commit analyses are skipped on subsequent runs. This is an intentional trade-off to avoid adding a paid worker or queue to a hobby deployment.

Free Render instances can restart at any time and lose local filesystem changes. Persistent application data therefore belongs in MongoDB, not on the Render filesystem.

## Resource limits

The sync caps and sequential processing are deliberate controls for Render's 512 MB Free instance and external API usage. Do not add uptime pingers: inbound traffic every 15 minutes prevents Render from spinning the service down.

The Render Blueprint explicitly sets `plan: free`, one instance, manual deploys, and a health check. Workspace billing limits and outbound bandwidth are configured separately in Render settings.

## Security notes

- JWT and session secrets are required at startup; there are no development fallback secrets in production.
- The OAuth callback puts the JWT in the URL fragment, not the query string, so it is not sent in the callback HTTP request.
- The `/auth/me` response is an allowlist and never returns the GitHub access token.
- GitHub tokens are encrypted at rest with AES-256-GCM. Treat the encryption key, MongoDB access, and backups as sensitive.
- The API uses Helmet, CORS allowlisting, rate limiting, a request-body size limit, and secure session-cookie flags in production.
