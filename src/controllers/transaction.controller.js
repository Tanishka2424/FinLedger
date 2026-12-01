const transactionModel = require("../models/transaction.model")
const ledgerModel = require("../models/ledger.model")
const accountModel = require("../models/account.model")
const emailService = require("../services/email.service")
const mongoose = require("mongoose")
const AppError = require("../utils/AppError")
const { isValidId, isNonEmptyString, parseAmount } = require("../utils/validators")

/**
 * TRANSFER FLOW (everything between steps 4-7 is ONE atomic MongoDB transaction):
 *  1. Validate input (ids, amount, idempotency key)
 *  2. Authorize: the sender account must belong to the caller
 *  3. Idempotency: replay / reject if this key was already used
 *  4. Lock the sender (bump lockVersion) so concurrent transfers serialize
 *  5. Re-check both accounts are ACTIVE and derive the sender's balance from the ledger - inside the session
 *  6. Write the transaction + DEBIT + CREDIT ledger entries
 *  7. Commit (or roll back everything)
 *  8. Best-effort email - a mail failure never undoes or fails a committed transfer
 */

const sameId = (a, b) => String(a) === String(b)

// Decide what to return when an idempotency key has been seen before.
function replayResponse(existing, req, res, payload) {
    if (!existing.initiatedBy || !sameId(existing.initiatedBy, req.user._id)) {
        // Don't reveal or return someone else's transaction.
        return res.status(409).json({ message: "Idempotency key already in use" })
    }

    const samePayload =
        sameId(existing.fromAccount, payload.fromAccount) &&
        sameId(existing.toAccount, payload.toAccount) &&
        existing.amount === payload.amount

    if (!samePayload) {
        return res.status(422).json({ message: "Idempotency key was already used with a different request" })
    }

    if (existing.status === "COMPLETED") {
        return res.status(200).json({ message: "Transaction already processed", transaction: existing })
    }
    if (existing.status === "PENDING") {
        return res.status(202).json({ message: "Transaction is still processing" })
    }
    return res.status(409).json({ message: `Transaction ended as ${existing.status}; use a new idempotency key` })
}

function sendError(res, error, fallbackMessage) {
    if (error.isAppError) {
        return res.status(error.status).json({ message: error.message })
    }
    console.error(fallbackMessage, error)
    return res.status(500).json({
        message: "Transaction failed. No money was moved; it is safe to retry with the same idempotency key."
    })
}

async function createTransaction(req, res) {
    const { fromAccount, toAccount, idempotencyKey } = req.body
    const amount = parseAmount(req.body.amount)

    if (!isValidId(fromAccount) || !isValidId(toAccount) || !isNonEmptyString(idempotencyKey, 128) || amount === null) {
        return res.status(400).json({
            message: "Valid fromAccount, toAccount, idempotencyKey and a positive amount (max 2 decimals) are required"
        })
    }

    if (sameId(fromAccount, toAccount)) {
        return res.status(400).json({ message: "Cannot transfer to the same account" })
    }

    // Authorization: only the owner can spend from an account. 404 (not 403) so ids can't be probed.
    const fromUserAccount = await accountModel.findOne({ _id: fromAccount, user: req.user._id })
    if (!fromUserAccount) {
        return res.status(404).json({ message: "Source account not found" })
    }

    const toUserAccount = await accountModel.findById(toAccount)
    if (!toUserAccount) {
        return res.status(404).json({ message: "Destination account not found" })
    }

    if (fromUserAccount.currency !== toUserAccount.currency) {
        return res.status(400).json({ message: "Currency mismatch between accounts" })
    }

    const payload = { fromAccount, toAccount, amount }

    const existing = await transactionModel.findOne({ idempotencyKey })
    if (existing) {
        return replayResponse(existing, req, res, payload)
    }

    const session = await mongoose.startSession()
    let transaction

    try {
        // withTransaction retries automatically on transient errors (e.g. the write conflict below).
        await session.withTransaction(async () => {
            // Lock + status check in one atomic write. Concurrent transfers from the same account
            // both write lockVersion -> one hits a write conflict and is retried after the other commits.
            const sender = await accountModel.findOneAndUpdate(
                { _id: fromAccount, user: req.user._id, status: "ACTIVE" },
                { $inc: { lockVersion: 1 } },
                { session, returnDocument: "after"}
            )
            if (!sender) throw new AppError(400, "Source account must be ACTIVE")

            const receiver = await accountModel.findOne({ _id: toAccount, status: "ACTIVE" }).session(session)
            if (!receiver) throw new AppError(400, "Destination account must be ACTIVE")

            const balance = await sender.getBalance(session)
            if (balance < amount) {
                throw new AppError(400, `Insufficient balance. Current balance is ${balance}. Requested amount is ${amount}`)
            }

            ;[ transaction ] = await transactionModel.create([ {
                fromAccount, toAccount, amount, idempotencyKey,
                initiatedBy: req.user._id,
                status: "COMPLETED" // atomic with the ledger writes below, so it is never half-done
            } ], { session })

            await ledgerModel.create([
                { account: fromAccount, amount, transaction: transaction._id, type: "DEBIT" },
                { account: toAccount, amount, transaction: transaction._id, type: "CREDIT" }
            ], { session, ordered: true })
        })
    } catch (error) {
        // Two simultaneous requests with the same key: the loser hits the unique index. Replay the winner.
        if (error.code === 11000) {
            const winner = await transactionModel.findOne({ idempotencyKey })
            if (winner) return replayResponse(winner, req, res, payload)
        }
        return sendError(res, error, "createTransaction failed:")
    } finally {
        await session.endSession()
    }

    // Fire-and-forget: the money has already moved, so email must neither fail NOR delay the response.
    // (On hosts that block SMTP, e.g. Render's free tier, waiting here stalled responses for ~2 minutes.)
    Promise.resolve()
        .then(() => emailService.sendTransactionEmail(req.user.email, req.user.name, amount, toAccount))
        .catch((error) => console.error("Transaction email failed:", error.message))

    return res.status(201).json({
        message: "Transaction completed successfully",
        transaction
    })
}

/**
 * POST /api/transactions/system/initial-funds  (system user only)
 * Mints money into an account by debiting the system user's account, which is allowed to go negative
 * (it is the source of funds). Same atomicity and idempotency guarantees as a normal transfer.
 */
async function createInitialFundsTransaction(req, res) {
    const { toAccount, idempotencyKey } = req.body
    const amount = parseAmount(req.body.amount)

    if (!isValidId(toAccount) || !isNonEmptyString(idempotencyKey, 128) || amount === null) {
        return res.status(400).json({
            message: "Valid toAccount, idempotencyKey and a positive amount (max 2 decimals) are required"
        })
    }

    const toUserAccount = await accountModel.findOne({ _id: toAccount, status: "ACTIVE" })
    if (!toUserAccount) {
        return res.status(400).json({ message: "Invalid or inactive toAccount" })
    }

    const fromUserAccount = await accountModel.findOne({ user: req.user._id, status: "ACTIVE" })
    if (!fromUserAccount) {
        return res.status(400).json({ message: "System user account not found" })
    }

    const payload = { fromAccount: fromUserAccount._id, toAccount, amount }

    const existing = await transactionModel.findOne({ idempotencyKey })
    if (existing) {
        return replayResponse(existing, req, res, payload)
    }

    const session = await mongoose.startSession()
    let transaction

    try {
        await session.withTransaction(async () => {
            ;[ transaction ] = await transactionModel.create([ {
                fromAccount: fromUserAccount._id, toAccount, amount, idempotencyKey,
                initiatedBy: req.user._id,
                status: "COMPLETED"
            } ], { session })

            await ledgerModel.create([
                { account: fromUserAccount._id, amount, transaction: transaction._id, type: "DEBIT" },
                { account: toAccount, amount, transaction: transaction._id, type: "CREDIT" }
            ], { session, ordered: true })
        })
    } catch (error) {
        if (error.code === 11000) {
            const winner = await transactionModel.findOne({ idempotencyKey })
            if (winner) return replayResponse(winner, req, res, payload)
        }
        return sendError(res, error, "createInitialFundsTransaction failed:")
    } finally {
        await session.endSession()
    }

    return res.status(201).json({
        message: "Initial funds transaction completed successfully",
        transaction
    })
}

/**
 * GET /api/transactions?page=1&limit=20&account=<accountId>
 * Transactions that touch any of the caller's accounts (optionally one account), newest first.
 */
async function getTransactionHistory(req, res) {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 50)
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1)

    let accountIds = await accountModel.find({ user: req.user._id }).distinct("_id")

    if (req.query.account !== undefined) {
        if (!isValidId(req.query.account) || !accountIds.some(id => sameId(id, req.query.account))) {
            return res.status(404).json({ message: "Account not found" })
        }
        accountIds = [ req.query.account ]
    }

    const filter = { $or: [ { fromAccount: { $in: accountIds } }, { toAccount: { $in: accountIds } } ] }

    const [ transactions, total ] = await Promise.all([
        transactionModel.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
        transactionModel.countDocuments(filter)
    ])

    return res.status(200).json({ page, limit, total, transactions })
}

module.exports = {
    createTransaction,
    createInitialFundsTransaction,
    getTransactionHistory
}