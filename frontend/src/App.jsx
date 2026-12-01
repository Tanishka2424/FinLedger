import { useEffect, useState, useCallback } from "react"
import { api, session } from "./api.js"
import Landing from "./Landing.jsx"

const inr = (n) => Number(n).toLocaleString("en-IN", { style: "currency", currency: "INR" })
const short = (id) => (id ? `…${String(id).slice(-6)}` : "")

export default function App() {
  const [user, setUser] = useState(session.get()?.user || null)
  const [note, setNote] = useState("")
  const [mode, setMode] = useState(null) // null = story landing, then "login" | "register"
  const slow = () => setNote("Server is waking up (free tier), this can take up to a minute…")

  if (!user && !mode) return <Landing onChoose={setMode} />
  if (!user) return <Auth initialMode={mode} onDone={(u) => setUser(u)} slow={slow} note={note} setNote={setNote} />
  return (
    <Dashboard
      user={user}
      slow={slow}
      note={note}
      setNote={setNote}
      onLogout={async () => { await api("/api/auth/logout", { method: "POST" }); session.clear(); setUser(null) }}
    />
  )
}

function Auth({ initialMode, onDone, slow, note, setNote }) {
  const [mode, setMode] = useState(initialMode)
  const [f, setF] = useState({ name: "", email: "", password: "" })
  const [err, setErr] = useState("")
  const [busy, setBusy] = useState(false)

  async function submit(e) {
    e.preventDefault()
    setErr(""); setBusy(true)
    try {
      const { status, data } = await api(`/api/auth/${mode}`, { method: "POST", body: f, onSlow: slow })
      if (status === 200 || status === 201) { session.set({ token: data.token, user: data.user }); onDone(data.user) }
      else setErr(data.message || `Error ${status}`)
    } catch { setErr("Cannot reach the server") }
    setBusy(false); setNote("")
  }

  return (
    <main className="card narrow">
      <h1>FinLedger</h1>
      <form onSubmit={submit}>
        {mode === "register" && <input placeholder="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required />}
        <input type="email" placeholder="Email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required />
        <input type="password" placeholder="Password (min 8)" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} required />
        <button disabled={busy}>{busy ? "Please wait…" : mode === "login" ? "Log in" : "Create account"}</button>
      </form>
      {err && <p className="err">{err}</p>}
      {note && <p className="muted">{note}</p>}
      <p className="muted link" onClick={() => setMode(mode === "login" ? "register" : "login")}>
        {mode === "login" ? "New here? Register" : "Have an account? Log in"}
      </p>
    </main>
  )
}

function Dashboard({ user, slow, note, setNote, onLogout }) {
  const [accounts, setAccounts] = useState([])
  const [balances, setBalances] = useState({})
  const [history, setHistory] = useState({ transactions: [], total: 0, page: 1 })
  const [msg, setMsg] = useState(null)

  const load = useCallback(async (page = 1) => {
    try {
      const a = await api("/api/accounts", { onSlow: slow })
      if (a.status === 401) return onLogout()
      const list = a.data.accounts || []
      setAccounts(list)
      const pairs = await Promise.all(list.map(async (x) => [x._id, (await api(`/api/accounts/balance/${x._id}`)).data.balance]))
      setBalances(Object.fromEntries(pairs))
      const h = await api(`/api/transactions?page=${page}&limit=10`)
      if (h.status === 200) setHistory(h.data)
    } catch { setMsg({ ok: false, text: "Cannot reach the server" }) }
    setNote("")
  }, [])

  useEffect(() => { load() }, [load])

  async function createAccount() {
    const { status, data } = await api("/api/accounts", { method: "POST" })
    setMsg(status === 201 ? { ok: true, text: "Account created" } : { ok: false, text: data.message || `Error ${status}` })
    load()
  }

  const mine = new Set(accounts.map((a) => a._id))
  const pages = Math.max(1, Math.ceil(history.total / 10))

  return (
    <main>
      <header className="row">
        <h1>FinLedger</h1>
        <span className="muted">{user.name} · <span className="link" onClick={onLogout}>Log out</span></span>
      </header>
      {note && <p className="muted">{note}</p>}
      {msg && <p className={msg.ok ? "ok" : "err"}>{msg.text}</p>}

      <section className="card">
        <div className="row"><h2>Accounts</h2><button onClick={createAccount}>+ New account</button></div>
        {accounts.length === 0 && <p className="muted">No accounts yet.</p>}
        {accounts.map((a) => (
          <div className="row item" key={a._id}>
            <div><code>{a._id}</code><div className="muted">{a.status} · {a.currency}</div></div>
            <strong>{balances[a._id] === undefined ? "…" : inr(balances[a._id])}</strong>
          </div>
        ))}
      </section>

      <Transfer accounts={accounts} onDone={(m) => { setMsg(m); load() }} />

      <section className="card">
        <h2>History</h2>
        {history.transactions.length === 0 && <p className="muted">No transactions yet.</p>}
        {history.transactions.map((t) => {
          const out = mine.has(t.fromAccount) && !mine.has(t.toAccount)
          const self = mine.has(t.fromAccount) && mine.has(t.toAccount)
          return (
            <div className="row item" key={t._id}>
              <div>
                <span>{self ? "Between your accounts" : out ? "Sent" : "Received"}</span>
                <div className="muted">{short(t.fromAccount)} → {short(t.toAccount)} · {new Date(t.createdAt).toLocaleString()} · {t.status}</div>
              </div>
              <strong className={out ? "neg" : "pos"}>{out ? "−" : self ? "" : "+"}{inr(t.amount)}</strong>
            </div>
          )
        })}
        <div className="row">
          <button disabled={history.page <= 1} onClick={() => load(history.page - 1)}>Prev</button>
          <span className="muted">Page {history.page} of {pages}</span>
          <button disabled={history.page >= pages} onClick={() => load(history.page + 1)}>Next</button>
        </div>
      </section>

      <Funding accounts={accounts} onDone={(m) => { setMsg(m); load() }} />
    </main>
  )
}

function Transfer({ accounts, onDone }) {
  const [from, setFrom] = useState("")
  const [to, setTo] = useState("")
  const [amount, setAmount] = useState("")
  // One key per *intent*: reused if the request is retried after a failure, renewed after a success.
  const [key, setKey] = useState(() => crypto.randomUUID())
  const [busy, setBusy] = useState(false)

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    try {
      const { status, data } = await api("/api/transactions", {
        method: "POST",
        body: { fromAccount: from || accounts[0]?._id, toAccount: to.trim(), amount: Number(amount), idempotencyKey: key },
      })
      if (status === 201 || status === 200) {
        onDone({ ok: true, text: status === 200 ? "Already processed (duplicate request ignored)" : "Transfer completed" })
        setKey(crypto.randomUUID()); setAmount(""); setTo("")
      } else onDone({ ok: false, text: data.message || `Error ${status}` })
    } catch { onDone({ ok: false, text: "Network error. Press Send again: it is safe to retry, the same key is reused." }) }
    setBusy(false)
  }

  return (
    <section className="card">
      <h2>Send money</h2>
      <form onSubmit={submit}>
        <select value={from} onChange={(e) => setFrom(e.target.value)}>
          {accounts.map((a) => <option key={a._id} value={a._id}>From {short(a._id)}</option>)}
        </select>
        <input placeholder="Destination account id" value={to} onChange={(e) => setTo(e.target.value)} required />
        <input type="number" step="0.01" min="0.01" placeholder="Amount (INR)" value={amount} onChange={(e) => setAmount(e.target.value)} required />
        <button disabled={busy || accounts.length === 0}>{busy ? "Sending…" : "Send"}</button>
      </form>
      <p className="muted">Idempotency key: <code>{key.slice(0, 8)}…</code></p>
    </section>
  )
}

function Funding({ accounts, onDone }) {
  const [to, setTo] = useState("")
  const [amount, setAmount] = useState("")

  async function submit(e) {
    e.preventDefault()
    const { status, data } = await api("/api/transactions/system/initial-funds", {
      method: "POST",
      body: { toAccount: to.trim() || accounts[0]?._id, amount: Number(amount), idempotencyKey: crypto.randomUUID() },
    })
    onDone(status === 201 ? { ok: true, text: "Funds added" } : { ok: false, text: data.message || `Error ${status}` })
  }

  return (
    <details className="card">
      <summary>System tools (system users only)</summary>
      <form onSubmit={submit}>
        <input placeholder="Account id to fund (blank = your first)" value={to} onChange={(e) => setTo(e.target.value)} />
        <input type="number" step="0.01" min="0.01" placeholder="Amount" value={amount} onChange={(e) => setAmount(e.target.value)} required />
        <button>Add funds</button>
      </form>
    </details>
  )
}
