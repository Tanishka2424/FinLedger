# FinLedger

A ledger-based banking backend (Node.js, Express, MongoDB) focused on **money-movement correctness**: atomic transfers, idempotent retries, concurrency safety and secure auth.

Live: `https://finledger-1.onrender.com` (free tier - the first request after idle can take ~30-60 s to wake; `GET /health` is a cheap probe).

## What it does

- Register / login / logout with JWT (bcrypt-hashed passwords, httpOnly cookie **or** `Authorization: Bearer`), logout revokes the token via a blacklist with a TTL index
- Multiple accounts per user; **balance is derived from the ledger** (sum of CREDIT minus DEBIT), never stored
- Transfers between accounts as a single **atomic MongoDB transaction** (transaction record + DEBIT entry + CREDIT entry commit together or not at all)
- **Idempotency keys**: a retried request returns the original result and never moves money twice
- **Concurrency-safe**: simultaneous transfers cannot overdraw an account
- **Immutable ledger**: ledger entries cannot be updated or deleted at the model level
- Paginated transaction history, transaction e-mail notifications (best-effort)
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
| Email sent after commit, errors swallowed | A mail outage must not fail or undo a committed transfer |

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

## Run locally

```bash
npm install
cp .env.example .env   # fill in values; MONGO_URI must be a replica set (Atlas works)
npm run dev            # or: node server.js
npm test               # Jest + supertest; spins up an in-memory replica set
```

`TEST_MONGO_URI` can point tests at an existing replica set instead.

## Tests

26 integration tests cover: ownership/authorization, atomic transfers + ledger entries, insufficient balance, invalid amounts, self-transfer, frozen accounts, **parallel transfers cannot overdraw**, idempotent retries (sequential and simultaneous), idempotency-key scoping, auth hygiene (no password logging, NoSQL-injection inputs, httpOnly cookie, logout revocation) and history isolation.

## Known limitations / roadmap

- Amounts are stored as 2-decimal `Number`s and rounded when summed. Production systems should store integer minor units (paise) or `Decimal128`.
- Access tokens last 3 days; refresh-token rotation with short-lived access tokens is planned.
- No deposit/withdraw or reversal flows yet (money enters via the system user only).
- Planned: Docker, Swagger/OpenAPI docs, React dashboard (Vercel), Redis caching, notification queue.

## Screenshots

1. Register User
<img width="1920" height="1080" alt="Register User" src="https://github.com/user-attachments/assets/1fc8abcc-fddd-466f-b440-c9db112e7633" />

2. Login User
<img width="1920" height="1080" alt="Login User" src="https://github.com/user-attachments/assets/9b314b05-228d-4dc4-8805-6e307d5564f8" />

3. Render
<img width="1920" height="1080" alt="Render deployment" src="https://github.com/user-attachments/assets/ff1b28d9-9376-4962-a7d0-83270a85ceeb" />
