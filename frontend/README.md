# FinLedger frontend

Minimal React (Vite) client for the FinLedger API: register/login, accounts and balances, send money (with idempotency keys), paginated history.

```bash
cp .env.example .env     # set VITE_API_URL
npm install
npm run dev              # http://localhost:5173
```

Auth uses the `Authorization: Bearer` header (the API cookie is `SameSite=Lax`, so it is not sent cross-site). The token is kept in `sessionStorage`.

Deploy: Vercel, root directory `frontend`, env `VITE_API_URL=https://finledger-1.onrender.com`, then set `CORS_ORIGIN` on the Render service to the Vercel URL.
