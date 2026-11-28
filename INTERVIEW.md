# FinLedger - interview notes (not for the public README; move/delete before pushing if you prefer)

## 30-second pitch
"FinLedger is a banking-style backend where I focused on the hard part of fintech: moving money correctly. Balances are derived from an immutable ledger, every transfer is one atomic MongoDB transaction, retries are idempotent, and concurrent transfers can't overdraw an account. I audited my own first version, found real bugs - an authorization hole, a race condition, password logging - wrote tests that reproduced them, then fixed them."

## Walk-through of one transfer
1. Validate ids, amount (positive, <=2 decimals, capped), idempotency key
2. Ownership check: sender account must belong to the caller
3. Idempotency lookup: replay if same user + same payload; 422 if payload differs; 409 if another user's key
4. Start a Mongo transaction: bump sender `lockVersion` (serializes concurrent transfers), re-check ACTIVE, compute balance from ledger *inside the session*, check funds
5. Insert transaction + DEBIT + CREDIT; commit. Anything throws -> full rollback
6. After commit, best-effort email

## The bugs story (your strongest material)
| Found | Impact | Fix | Proof |
|---|---|---|---|
| Sender account never checked against caller | Any user could spend any account | `user: req.user._id` in lookup, 404 otherwise | test: other user's debit rejected |
| Balance read outside the transaction | Parallel transfers overdraw | lock write + in-session balance read | test: 6 parallel x30 on 100 -> exactly 3 succeed; with lock removed 6 succeed (account -80) |
| Leftover 15 s `setTimeout` in the transaction | Slow, long-held sessions | removed | transfer tests dropped from ~15 s to ~0.3 s |
| `console.log(password, hash)` in login | Plaintext passwords in logs | removed | test spies on console.log |
| Idempotency key global & unbound | Key leaks another user's transaction; reuse with different payload | scoped to user, payload-bound | 3 tests |
| Error path never aborted/ended session | Session leak | `withTransaction` + `finally endSession` | - |
| Login accepted objects | NoSQL operator injection | type checks | test |

## Questions to expect
**Why derive balance instead of storing it?** One source of truth; can't drift; auditable. Cost: aggregation per read/transfer - fine at this scale; at scale you'd keep a cached/checkpointed balance updated in the same transaction.

**Why does the lock work?** Two transactions updating the same document: MongoDB's snapshot isolation makes the second one fail with a WriteConflict (a TransientTransactionError); `withTransaction` retries it, and the retry sees the first's committed ledger entries. I verified by mutation: replacing the lock with a plain read lets all parallel transfers through. (Note: Mongoose `timestamps` adds `updatedAt` to every update, so even a "no-op" update writes - I only noticed that while testing.)

**Alternatives?** Conditional atomic update on a stored balance (`$gte` + `$inc`), or a distributed lock. Mine keeps the ledger as truth.

**Idempotency - how do you handle two identical requests at the same instant?** Unique index on the key; the loser gets a duplicate-key error (or retries into it), I re-fetch the winner and replay. Tested with 4 simultaneous identical requests -> 1 transaction.

**Why client-generated keys?** Only the client knows whether two requests are the "same intent"; a server-generated key can't dedupe a retry.

**Why 404 instead of 403 for someone else's account?** Don't confirm the id exists.

**Floats for money?** Honest answer: known limitation. Values are restricted to 2 decimals and rounded on sum, but the right fix is integer paise or Decimal128. I'd do that migration next.

**Why JWT + blacklist, isn't that stateful?** Logout needs revocation; the blacklist has a TTL index equal to token lifetime so it cleans itself. Next step: short-lived access token + rotating refresh token.

**Why are transactions never "PENDING"/"FAILED"?** Everything is inside one DB transaction, so state is atomic - committed or absent. PENDING/FAILED would matter if a transfer spanned external systems (bank rails); I'd add a state machine/outbox then.

**How would you scale it?** Index ledger by account; checkpoint balances; shard by account; move email to a queue (outbox pattern); rate-limit per user; read replicas for history.

**What's NOT built (say this before they ask):** deposits/withdrawals, reversals, refresh tokens, frontend, Docker. Tests are integration-level; no unit tests or load tests.

## Don'ts
- Don't say "production-grade" or "bank-level security". Say "designed for correctness; here are the tests".
- Don't claim a frontend unless it exists.
