const userModel = require("../models/user.model")
const jwt = require("jsonwebtoken")
const tokenBlackListModel = require("../models/blackList.model")

const getToken = (req) => req.cookies?.token || req.headers.authorization?.split(" ")[ 1 ]

/**
 * Shared auth flow: token present -> not blacklisted -> signature/expiry valid -> user still exists.
 * Returns the user (optionally selecting hidden fields) or sends a 401 and returns null.
 */
async function authenticate(req, res, select = "") {
    const token = getToken(req)

    if (!token) {
        res.status(401).json({ message: "Unauthorized access, token is missing" })
        return null
    }

    try {
        if (await tokenBlackListModel.findOne({ token })) {
            res.status(401).json({ message: "Unauthorized access, token is invalid" })
            return null
        }

        const decoded = jwt.verify(token, process.env.JWT_SECRET)
        const user = await userModel.findById(decoded.userId).select(select)

        if (!user) {
            res.status(401).json({ message: "Unauthorized access, token is invalid" })
            return null
        }

        return user
    } catch (err) {
        res.status(401).json({ message: "Unauthorized access, token is invalid" })
        return null
    }
}

async function authMiddleware(req, res, next) {
    const user = await authenticate(req, res)
    if (!user) return

    req.user = user
    return next()
}

async function authSystemUserMiddleware(req, res, next) {
    const user = await authenticate(req, res, "+systemUser")
    if (!user) return

    if (!user.systemUser) {
        return res.status(403).json({ message: "Forbidden access, not a system user" })
    }

    req.user = user
    return next()
}

module.exports = {
    authMiddleware,
    authSystemUserMiddleware
}
