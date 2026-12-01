const BASE = (import.meta.env.VITE_API_URL || "http://localhost:3000").replace(/\/$/, "")

// sessionStorage: cleared when the tab closes. Trade-off: any XSS could read it (a cookie-less SPA can't avoid this).
export const session = {
  get: () => { try { return JSON.parse(sessionStorage.getItem("fl") || "null") } catch { return null } },
  set: (v) => sessionStorage.setItem("fl", JSON.stringify(v)),
  clear: () => sessionStorage.removeItem("fl"),
}

// Returns { status, data }. Never throws on HTTP errors, only on network failure.
export async function api(path, { method = "GET", body, onSlow } = {}) {
  const token = session.get()?.token
  const slow = onSlow ? setTimeout(onSlow, 4000) : null // Render free tier cold start
  try {
    const res = await fetch(BASE + path, {
      method,
      headers: {
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    })
    const data = await res.json().catch(() => ({}))
    return { status: res.status, data }
  } finally {
    if (slow) clearTimeout(slow)
  }
}
