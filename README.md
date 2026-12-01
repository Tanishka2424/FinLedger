# FinLedger

[![CI](https://github.com/Tanishka2424/FinLedger/actions/workflows/ci.yml/badge.svg)](https://github.com/Tanishka2424/FinLedger/actions/workflows/ci.yml)

A full-stack, ledger-based banking app (Node.js, Express, MongoDB, React) focused on **money-movement correctness**: atomic transfers, idempotent retries, concurrency safety and secure auth, covered by 28 integration tests that run in CI.

- **Live app:** https://fin-ledger-five.vercel.app
- **Live API:** https://finledger-1.onrender.com 

> Both run on free tiers: the first request after idle can take 30 to 60 seconds while the API wakes up. The app shows a notice when that happens.

## Screenshots

| Story landing | Dashboard |
|---|---|
| ![Story landing](docs/app-story.png) | ![Dashboard](docs/app-dashboard.png) |

| Health check | Transfer (201) |
|---|---|
| ![Health](docs/health.png) | ![Transfer](docs/transfer-201.png) |

| Ownership check (404) | Tests |
|---|---|
| ![Security](docs/security-404.png) | ![Tests](docs/tests-passing.png) |

## Architecture

```
Browser (React + Vite, Vercel)
   |  HTTPS, Authorization: Bearer <JWT>
   v
API (Node.js + Express, Render)
   |  Mongoose, multi-document transactions
   v
MongoDB Atlas (replica set)
```

## What it does

- Register / login / logout with JWT (bcrypt-hashed passwords, httpOnly cookie **or** `Authorization: Bearer`); logout revokes the token via a blacklist with a TTL index
- Multiple accounts per user; **balance is derived from the ledger** (sum of CREDIT minus DEBIT), never stored
- Transfers as a single **atomic MongoDB transaction** (transaction record + DEBIT entry + CREDIT entry commit together or not at all)
- **Idempotency keys**: a retried request returns the original result and never moves money twice
- **Concurrency-safe**: simultaneous transfers cannot overdraw an account
- **Immutable ledger**: ledger entries cannot be updated or deleted at the model level
- Paginated transaction history; best-effort transaction e-mail notifications
- System-user endpoint to mint initial funds

## Design decisions (and why)

| Decision | Reason |
|---|---|
| Balance computed from ledger entries | Single source of truth; no stored balance that can drift from history |
| Debit + credit + transaction in one `withTransaction` | A crash mid-transfer can never leave money debited but not credited |
| Sender account is "locked" by bumping `lockVersion` inside the transaction | Concurrent transfers from one account write the same document, MongoDB raises a write conflict on one, `withTransaction` retries it after the other commits, so the balance check always sees the latest ledger |
| Idempotency key is client-supplied, unique-indexed, scoped to the initiating user, and bound to the payload | Same key + same payload = replay; different payload = 422; another user's key = 409 (nothing leaked) |
| Failed transfers are rolled back, not stored as FAILED | A retry with the same key then simply works |
| Sender ownership checked server-side | Never trust an account id from the client |
| Email sent in the background after commit, errors swallowed | A mail outage must neither fail, undo nor delay a committed transfer |

## Frontend

React (Vite), no UI library. Folder: `frontend/`.

- **Animated story landing** (bank doors open, Alice sends money to Bob, then pick an action), built with SVG + CSS animation. It has a Skip button, a single `SPEED` constant, and is disabled for visitors who prefer reduced motion.
- **Auth:** the app sends the JWT in an `Authorization: Bearer` header and keeps it in `sessionStorage`. The API cookie is `SameSite=Lax`, so it is not sent from a different site (Vercel to Render). Trade-off: any XSS could read `sessionStorage`; the app renders no user-supplied HTML.
- **Safe retries:** the transfer form creates one idempotency key per intent, reuses it if the request is retried after a network error, and renews it only after a success.
- **Cold-start notice** after 4 seconds without a response.
- Dashboard: accounts and balances, send money, paginated history, and a system-tools panel (system users only).

## API

| Method | Route | Auth | Notes |
|---|---|---|---|
| POST | `/api/auth/register` | - | name, email, password (min 8) |
| POST | `/api/auth/login` | - | returns user + token, sets httpOnly cookie |
| POST | `/api/auth/logout` | - | revokes the token |
| POST | `/api/accounts` | user | create an account |
| GET | `/api/accounts` | user | list my accounts |
| GET | `/api/accounts/balance/:accountId` | user | balance from ledger |
| POST | `/api/transactions` | user | `{ fromAccount, toAccount, amount, idempotencyKey }` |
| GET | `/api/transactions?page&limit&account` | user | my transaction history |
| POST | `/api/transactions/system/initial-funds` | system user | `{ toAccount, amount, idempotencyKey }` |
| GET | `/health` | - | liveness + DB state |

## Try it

New accounts start with a balance of 0, and money enters the system only through a system user (a deliberate rule, see below). To see a transfer end to end, register, create two accounts, and fund one using a system user's **System tools** panel. A sandbox "test money" mode for visitors is planned.

## Run locally

```bash
# backend (repo root)
npm install
cp .env.example .env     # fill in values; MONGO_URI must be a replica set (Atlas works)
node server.js           # http://localhost:3000

# frontend
cd frontend
cp .env.example .env     # VITE_API_URL=http://localhost:3000
npm install
npm run dev              # http://localhost:5173
```

Set `CORS_ORIGIN=http://localhost:5173` in the backend `.env` so the browser may call the API. For several origins, separate them with commas.

### Environment variables (backend)

`PORT`, `NODE_ENV`, `MONGO_URI`, `JWT_SECRET`, `CORS_ORIGIN`, and (optional, for email) `EMAIL_USER`, `CLIENT_ID`, `CLIENT_SECRET`, `REFRESH_TOKEN`. See `.env.example`.

## Tests and CI

```bash
npm test    # Jest + supertest
```

28 integration tests cover: ownership/authorization, atomic transfers + ledger entries, insufficient balance, invalid amounts, self-transfer, frozen accounts, **parallel transfers cannot overdraw**, idempotent retries (sequential and simultaneous), idempotency-key scoping, email failures never blocking or failing a transfer, auth hygiene (no password logging, NoSQL-injection inputs, httpOnly cookie, logout revocation) and history isolation.

Tests start an in-memory replica set. To use your own, set `TEST_MONGO_URI`; **the database name must contain "test"**, because the suite clears its data and refuses to run otherwise.

GitHub Actions runs two jobs on every push and pull request: the backend tests (against a MongoDB replica-set container) and a frontend production build.

## Deployment

- **API:** Render (`node server.js`), MongoDB Atlas
- **Frontend:** Vercel, root directory `frontend`, env `VITE_API_URL=<API URL>`
- Add the Vercel URL to `CORS_ORIGIN` on the API service.

## Project structure

```
src/         Express API (routes, controllers, models, middleware, services)
tests/       Jest integration tests
frontend/    React (Vite) app
docs/        Screenshots
.github/     CI workflow
```

## Known limitations / roadmap

- **Email notifications:** sent in the background and never block a transfer. Render's free tier blocks outbound SMTP (ports 465/587), so on the live deployment they do not go out; they work locally. Production fix: an HTTPS email API (Gmail API / Resend) or a paid instance.
- Amounts are stored as 2-decimal `Number`s and rounded when summed. Production systems should store integer minor units (paise) or `Decimal128`.
- Access tokens last 3 days; refresh-token rotation with short-lived access tokens is planned.
- No deposit/withdraw or reversal flows yet (money enters via the system user only).
- No visitor sandbox ("test money") mode yet; the frontend has no automated tests of its own.
- Planned: Swagger/OpenAPI docs, Docker, Redis caching, notification queue.