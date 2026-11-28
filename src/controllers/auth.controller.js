const userModel = require("../models/user.model")
const jwt = require("jsonwebtoken")
const emailService = require("../services/email.service")
const tokenBlackListModel = require("../models/blackList.model")
const { isNonEmptyString } = require("../utils/validators")

const cookieOptions = {
    httpOnly: true, // not readable from JS -> limits token theft via XSS
    sameSite: "lax", // limits CSRF for cookie-based auth
    secure: process.env.NODE_ENV === "production",
    maxAge: 3 * 24 * 60 * 60 * 1000 // same as the JWT lifetime
}

const signToken = (userId) => jwt.sign({ userId }, process.env.JWT_SECRET, { expiresIn: "3d" })

/**
* - user register controller
* - POST /api/auth/register
*/
async function userRegisterController(req, res) {
    const { email, password, name } = req.body

    // typeof checks stop operator objects like { "$gt": "" } from reaching Mongo queries
    if (!isNonEmptyString(email) || !isNonEmptyString(password, 128) || !isNonEmptyString(name, 100)) {
        return res.status(400).json({ message: "email, password and name are required strings" })
    }

    const isExists = await userModel.findOne({ email })

    if (isExists) {
        return res.status(422).json({
            message: "User already exists with email.",
            status: "failed"
        })
    }

    const user = await userModel.create({ email, password, name }) // schema validation errors -> 400 via error handler

    const token = signToken(user._id)

    res.cookie("token", token, cookieOptions)

    res.status(201).json({
        user: {
            _id: user._id,
            email: user.email,
            name: user.name
        },
        token
    })

    try {
        await emailService.sendRegistrationEmail(user.email, user.name)
    } catch (error) {
        console.error("Registration email failed:", error.message)
    }
}

/**
 * - User Login Controller
 * - POST /api/auth/login
  */

async function userLoginController(req, res) {
    const { email, password } = req.body

    if (!isNonEmptyString(email) || !isNonEmptyString(password, 128)) {
        return res.status(400).json({ message: "email and password are required strings" })
    }

    const user = await userModel.findOne({ email: email.trim().toLowerCase() }).select("+password")

    // Same message for unknown email and wrong password -> no account enumeration
    if (!user || !(await user.comparePassword(password))) {
        return res.status(401).json({
            message: "Email or password is INVALID"
        })
    }

    const token = signToken(user._id)

    res.cookie("token", token, cookieOptions)

    res.status(200).json({
        user: {
            _id: user._id,
            email: user.email,
            name: user.name
        },
        token
    })

}


/**
 * - User Logout Controller
 * - POST /api/auth/logout
  */
async function userLogoutController(req, res) {
    const token = req.cookies?.token || req.headers.authorization?.split(" ")[ 1 ]

    if (token) {
        try {
            // Only blacklist genuine tokens, so anonymous callers can't fill the collection with junk.
            jwt.verify(token, process.env.JWT_SECRET)
            await tokenBlackListModel.create({ token })
        } catch (error) {
            // invalid/expired token (nothing to revoke) or already blacklisted (E11000): both are fine
        }
    }

    res.clearCookie("token", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" })

    res.status(200).json({
        message: "User logged out successfully"
    })

}


module.exports = {
    userRegisterController,
    userLoginController,
    userLogoutController
}
