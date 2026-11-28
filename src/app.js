const express = require("express")
const cookieParser = require("cookie-parser")
const helmet = require("helmet")
const cors = require("cors")
const rateLimit = require("express-rate-limit")
const mongoose = require("mongoose")

const app = express()

app.set("trust proxy", 1) // Render sits behind a proxy; needed for correct client IPs in rate limiting

app.use(helmet())
app.use(cors({
    // e.g. CORS_ORIGIN=https://finledger.vercel.app,http://localhost:5173
    origin: (process.env.CORS_ORIGIN || "").split(",").map(o => o.trim()).filter(Boolean),
    credentials: true
}))
app.use(express.json({ limit: "10kb" }))
app.use(cookieParser())

// Brute-force protection on login/register. Skipped under test so suites aren't throttled.
const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => process.env.NODE_ENV === "test",
    message: { message: "Too many attempts, please try again later" }
})

/**
 * - Routes required
 */
const authRouter = require("./routes/auth.routes")
const accountRouter = require("./routes/account.routes")
const transactionRoutes = require("./routes/transaction.routes")

/**
 * - Use Routes
 */

app.get("/", (req, res) => {
    res.send("Ledger Service is up and running")
})

// Cheap liveness probe (also handy for keep-warm pings on Render's free tier)
app.get("/health", (req, res) => {
    res.status(200).json({ status: "ok", db: mongoose.connection.readyState === 1 ? "connected" : "disconnected" })
})

app.use("/api/auth", authLimiter, authRouter)
app.use("/api/accounts", accountRouter)
app.use("/api/transactions", transactionRoutes)

app.use((req, res) => {
    res.status(404).json({ message: "Route not found" })
})

// Central error handler: bad input -> 4xx instead of leaking stack traces as 500s.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
    if (err.type === "entity.parse.failed") return res.status(400).json({ message: "Malformed JSON body" })
    if (err.name === "ValidationError") {
        return res.status(400).json({ message: Object.values(err.errors).map(e => e.message).join(", ") })
    }
    if (err.name === "CastError") return res.status(400).json({ message: "Invalid id or value" })
    if (err.code === 11000) return res.status(409).json({ message: "Duplicate value" })

    console.error(err)
    res.status(500).json({ message: "Internal server error" })
})

module.exports = app
