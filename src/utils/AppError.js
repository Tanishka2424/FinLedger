// Operational error with an HTTP status; thrown inside transactions to abort them cleanly.
class AppError extends Error {
    constructor(status, message) {
        super(message)
        this.status = status
        this.isAppError = true
    }
}

module.exports = AppError
