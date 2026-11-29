const h = require("./setup")
const { request, app } = h
const { randomUUID } = require("crypto")

jest.setTimeout(60000)

let system
beforeAll(async () => {
    await h.connect()
    system = await h.createSystemUser()
})
afterAll(h.disconnect)

// Helper: two users, each with an account; the first one funded.
async function setup(fundAmount = 100) {
    const a = await h.registerUser("Alice")
    const b = await h.registerUser("Bob")
    a.account = await h.createAccount(a.token)
    b.account = await h.createAccount(b.token)
    if (fundAmount) {
        const res = await h.fund(system, a.account._id, fundAmount, randomUUID())
        expect(res.status).toBe(201)
    }
    return { a, b }
}

describe("authorization", () => {
    test("a user cannot debit an account they do not own", async () => {
        const { a, b } = await setup(100)
        const res = await h.transfer(b.token, { fromAccount: a.account._id, toAccount: b.account._id, amount: 50, idempotencyKey: randomUUID() })
        expect(res.status).toBeGreaterThanOrEqual(400)
        expect(await h.balanceOf(a.token, a.account._id)).toBe(100)
        expect(await h.balanceOf(b.token, b.account._id)).toBe(0)
    })

    test("only a system user can mint initial funds", async () => {
        const { a } = await setup(0)
        const res = await h.fund({ token: a.token }, a.account._id, 100, randomUUID())
        expect(res.status).toBe(403)
    })

    test("protected routes reject missing and logged-out tokens", async () => {
        const a = await h.registerUser()
        expect((await request(app).get("/api/accounts")).status).toBe(401)
        await request(app).post("/api/auth/logout").set("Authorization", `Bearer ${a.token}`)
        expect((await request(app).get("/api/accounts").set("Authorization", `Bearer ${a.token}`)).status).toBe(401)
    })
})

describe("transfer correctness", () => {
    test("a valid transfer moves money and writes two ledger entries", async () => {
        const { a, b } = await setup(100)
        const res = await h.transfer(a.token, { fromAccount: a.account._id, toAccount: b.account._id, amount: 40, idempotencyKey: randomUUID() })
        expect(res.status).toBe(201)
        expect(await h.balanceOf(a.token, a.account._id)).toBe(60)
        expect(await h.balanceOf(b.token, b.account._id)).toBe(40)
        expect(await h.ledgerModel.countDocuments({ transaction: res.body.transaction._id })).toBe(2)
    })

    test("insufficient balance is rejected and leaves no trace", async () => {
        const { a, b } = await setup(10)
        const key = randomUUID()
        const res = await h.transfer(a.token, { fromAccount: a.account._id, toAccount: b.account._id, amount: 50, idempotencyKey: key })
        expect(res.status).toBe(400)
        expect(await h.transactionModel.countDocuments({ idempotencyKey: key })).toBe(0)
        expect(await h.balanceOf(a.token, a.account._id)).toBe(10)
    })

    test.each([[0], [-5], ["abc"], [1.234], [null], [1e12], [{ $gt: 0 }]])("invalid amount %p is rejected", async (amount) => {
        const { a, b } = await setup(100)
        const res = await h.transfer(a.token, { fromAccount: a.account._id, toAccount: b.account._id, amount, idempotencyKey: randomUUID() })
        expect(res.status).toBe(400)
        expect(await h.balanceOf(a.token, a.account._id)).toBe(100)
    })

    test("self transfer is rejected", async () => {
        const { a } = await setup(100)
        const res = await h.transfer(a.token, { fromAccount: a.account._id, toAccount: a.account._id, amount: 10, idempotencyKey: randomUUID() })
        expect(res.status).toBe(400)
    })

    test("frozen accounts cannot send or receive", async () => {
        const { a, b } = await setup(100)
        await require("../src/models/account.model").updateOne({ _id: b.account._id }, { status: "FROZEN" })
        const res = await h.transfer(a.token, { fromAccount: a.account._id, toAccount: b.account._id, amount: 10, idempotencyKey: randomUUID() })
        expect(res.status).toBe(400)
    })
})

describe("concurrency", () => {
    test("parallel transfers can never overdraw an account", async () => {
        const { a, b } = await setup(100)
        // 6 simultaneous transfers of 30 against a balance of 100: at most 3 can succeed.
        const results = await Promise.all(Array.from({ length: 6 }, () =>
            h.transfer(a.token, { fromAccount: a.account._id, toAccount: b.account._id, amount: 30, idempotencyKey: randomUUID() })))
        const ok = results.filter(r => r.status === 201).length
        expect(ok).toBe(3)
        expect(await h.balanceOf(a.token, a.account._id)).toBe(10)
        expect(await h.balanceOf(b.token, b.account._id)).toBe(90)
    })
})

describe("email must not block responses", () => {
    test("a transfer replies quickly even if the email service hangs forever", async () => {
        const { a, b } = await setup(100)
        const emailService = require("../src/services/email.service")
        emailService.sendTransactionEmail.mockImplementationOnce(() => new Promise(() => {})) // never resolves
        const started = Date.now()
        const res = await h.transfer(a.token, { fromAccount: a.account._id, toAccount: b.account._id, amount: 10, idempotencyKey: randomUUID() })
        expect(res.status).toBe(201)
        expect(Date.now() - started).toBeLessThan(5000)
    })

    test("a transfer still succeeds if the email service throws", async () => {
        const { a, b } = await setup(100)
        const emailService = require("../src/services/email.service")
        emailService.sendTransactionEmail.mockImplementationOnce(() => Promise.reject(new Error("smtp blocked")))
        const spy = jest.spyOn(console, "error").mockImplementation(() => {})
        const res = await h.transfer(a.token, { fromAccount: a.account._id, toAccount: b.account._id, amount: 10, idempotencyKey: randomUUID() })
        spy.mockRestore()
        expect(res.status).toBe(201)
    })
})

describe("idempotency", () => {
    test("retrying with the same key does not move money twice", async () => {
        const { a, b } = await setup(100)
        const body = { fromAccount: a.account._id, toAccount: b.account._id, amount: 25, idempotencyKey: randomUUID() }
        const first = await h.transfer(a.token, body)
        const retry = await h.transfer(a.token, body)
        expect(first.status).toBe(201)
        expect(retry.status).toBe(200)
        expect(retry.body.transaction._id).toBe(first.body.transaction._id)
        expect(await h.balanceOf(a.token, a.account._id)).toBe(75)
    })

    test("simultaneous duplicates of the same key execute once", async () => {
        const { a, b } = await setup(100)
        const body = { fromAccount: a.account._id, toAccount: b.account._id, amount: 25, idempotencyKey: randomUUID() }
        const results = await Promise.all([1, 2, 3, 4].map(() => h.transfer(a.token, body)))
        expect(results.every(r => [200, 201, 202].includes(r.status))).toBe(true)
        expect(await h.balanceOf(a.token, a.account._id)).toBe(75)
        expect(await h.transactionModel.countDocuments({ idempotencyKey: body.idempotencyKey })).toBe(1)
    })

    test("the same key with a different payload is rejected", async () => {
        const { a, b } = await setup(100)
        const key = randomUUID()
        await h.transfer(a.token, { fromAccount: a.account._id, toAccount: b.account._id, amount: 10, idempotencyKey: key })
        const res = await h.transfer(a.token, { fromAccount: a.account._id, toAccount: b.account._id, amount: 99, idempotencyKey: key })
        expect(res.status).toBe(422)
    })

    test("another user's key never leaks their transaction", async () => {
        const { a, b } = await setup(100)
        const c = await h.registerUser("Carol")
        c.account = await h.createAccount(c.token)
        const key = randomUUID()
        await h.transfer(a.token, { fromAccount: a.account._id, toAccount: b.account._id, amount: 10, idempotencyKey: key })
        const res = await h.transfer(c.token, { fromAccount: c.account._id, toAccount: b.account._id, amount: 10, idempotencyKey: key })
        expect(res.status).toBe(409)
        expect(res.body.transaction).toBeUndefined()
    })

    test("initial funds are idempotent too", async () => {
        const { a } = await setup(0)
        const key = randomUUID()
        await h.fund(system, a.account._id, 100, key)
        const again = await h.fund(system, a.account._id, 100, key)
        expect(again.status).toBe(200)
        expect(await h.balanceOf(a.token, a.account._id)).toBe(100)
    })
})

describe("auth hygiene", () => {
    test("login never logs the plaintext password or the hash", async () => {
        const a = await h.registerUser()
        const spy = jest.spyOn(console, "log").mockImplementation(() => {})
        await request(app).post("/api/auth/login").send({ email: a.email, password: "Password@123" })
        const logged = JSON.stringify(spy.mock.calls)
        spy.mockRestore()
        expect(logged).not.toContain("Password@123")
        expect(logged).not.toContain("$2")
    })

    test("login rejects non-string credentials (NoSQL injection)", async () => {
        await h.registerUser()
        const res = await request(app).post("/api/auth/login").send({ email: { $gt: "" }, password: "Password@123" })
        expect(res.status).toBe(400)
    })

    test("duplicate registration is rejected and bad input returns 400, not 500", async () => {
        const a = await h.registerUser()
        const dup = await request(app).post("/api/auth/register").send({ email: a.email, password: "Password@123", name: "X" })
        expect(dup.status).toBe(422)
        const bad = await request(app).post("/api/auth/register").send({ email: "nope", password: "1", name: "" })
        expect(bad.status).toBe(400)
    })

    test("auth cookie is httpOnly", async () => {
        const a = await h.registerUser()
        const setCookie = a.res.headers["set-cookie"].join(";")
        expect(setCookie).toMatch(/HttpOnly/i)
    })
})

describe("history and misc", () => {
    test("history lists only the caller's transactions", async () => {
        const { a, b } = await setup(100)
        const c = await h.registerUser("Carol")
        await h.transfer(a.token, { fromAccount: a.account._id, toAccount: b.account._id, amount: 10, idempotencyKey: randomUUID() })
        const mine = await request(app).get("/api/transactions").set("Authorization", `Bearer ${a.token}`)
        const theirs = await request(app).get("/api/transactions").set("Authorization", `Bearer ${c.token}`)
        expect(mine.status).toBe(200)
        expect(mine.body.transactions.length).toBe(2) // initial funds + transfer
        expect(theirs.body.transactions.length).toBe(0)
    })

    test("malformed account id returns 400, health endpoint is up", async () => {
        const a = await h.registerUser()
        const res = await request(app).get("/api/accounts/balance/not-an-id").set("Authorization", `Bearer ${a.token}`)
        expect(res.status).toBe(400)
        expect((await request(app).get("/health")).status).toBe(200)
    })
})