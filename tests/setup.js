// Test harness: real MongoDB replica set (transactions need one).
// Uses TEST_MONGO_URI if provided, otherwise spins up mongodb-memory-server.
process.env.JWT_SECRET = "test-secret"
process.env.NODE_ENV = "test"

jest.mock("../src/services/email.service", () => ({
    sendRegistrationEmail: jest.fn().mockResolvedValue(undefined),
    sendTransactionEmail: jest.fn().mockResolvedValue(undefined)
}))

const mongoose = require("mongoose")
const request = require("supertest")
const userModel = require("../src/models/user.model")
const accountModel = require("../src/models/account.model")
const transactionModel = require("../src/models/transaction.model")
const ledgerModel = require("../src/models/ledger.model")
const blackListModel = require("../src/models/blackList.model")
const app = require("../src/app")

let memoryServer

async function connect() {
    let uri = process.env.TEST_MONGO_URI
    if (!uri) {
        const { MongoMemoryReplSet } = require("mongodb-memory-server")
        memoryServer = await MongoMemoryReplSet.create({ replSet: { count: 1 } })
        uri = memoryServer.getUri("finledger_test")
    }
    await mongoose.connect(uri)
    // SAFETY: this suite wipes the database. Refuse to run unless it is clearly a test database.
    if (!/test/i.test(mongoose.connection.name)) {
        await mongoose.disconnect()
        throw new Error(`Refusing to run tests against database "${mongoose.connection.name}". Use a database whose name contains "test".`)
    }
        // Clear data with plain read/write permissions (dropDatabase needs extra rights on Atlas users).
    for (const collection of await mongoose.connection.db.collections()) {
        await collection.deleteMany({})
    }
    await Promise.all([userModel, accountModel, transactionModel, ledgerModel, blackListModel].map(m => m.init()))
}

async function disconnect() {
    await mongoose.disconnect()
    if (memoryServer) await memoryServer.stop()
}

let counter = 0
async function registerUser(name = "User") {
    counter += 1
    const email = `user${Date.now()}_${counter}@test.com`
    const res = await request(app).post("/api/auth/register").send({ email, password: "Password@123", name })
    return { token: res.body.token, user: res.body.user, email, res }
}

async function createAccount(token) {
    const res = await request(app).post("/api/accounts").set("Authorization", `Bearer ${token}`)
    return res.body.account
}

// System user is created directly (systemUser is immutable and not settable via the API).
async function createSystemUser() {
    counter += 1
    const user = await userModel.create({ email: `system${Date.now()}_${counter}@test.com`, name: "System", password: "Password@123", systemUser: true })
    const login = await request(app).post("/api/auth/login").send({ email: user.email, password: "Password@123" })
    const account = await createAccount(login.body.token)
    return { token: login.body.token, account }
}

async function fund(system, accountId, amount, key) {
    return request(app).post("/api/transactions/system/initial-funds")
        .set("Authorization", `Bearer ${system.token}`)
        .send({ toAccount: accountId, amount, idempotencyKey: key })
}

function transfer(token, body) {
    return request(app).post("/api/transactions").set("Authorization", `Bearer ${token}`).send(body)
}

async function balanceOf(token, accountId) {
    const res = await request(app).get(`/api/accounts/balance/${accountId}`).set("Authorization", `Bearer ${token}`)
    return res.body.balance
}

module.exports = { app, request, connect, disconnect, registerUser, createAccount, createSystemUser, fund, transfer, balanceOf, ledgerModel, transactionModel }
