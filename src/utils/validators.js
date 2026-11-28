const mongoose = require("mongoose")

const MAX_AMOUNT = 10_000_000 // per-transfer cap (INR)

const isValidId = (v) => typeof v === "string" && mongoose.isValidObjectId(v)

const isNonEmptyString = (v, max = 256) => typeof v === "string" && v.trim().length > 0 && v.length <= max

/**
 * Returns a positive amount with at most 2 decimal places, or null.
 * Accepts numbers or numeric strings; rejects NaN, Infinity, objects, negatives, zero.
 */
function parseAmount(value) {
    if (typeof value === "string" && /^\d+(\.\d{1,2})?$/.test(value.trim())) value = Number(value)
    if (typeof value !== "number" || !Number.isFinite(value)) return null
    if (value <= 0 || value > MAX_AMOUNT) return null
    if (Math.round(value * 100) / 100 !== value) return null
    return value
}

module.exports = { isValidId, isNonEmptyString, parseAmount, MAX_AMOUNT }
