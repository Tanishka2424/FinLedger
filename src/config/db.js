const mongoose = require("mongoose");

async function connectToDB() {
    try {
        await mongoose.connect(process.env.MONGO_URI)
        console.log("Server connected to MongoDB");
    } catch (err) {
        console.error("MongoDB Connection Error:");
        console.error(err);
        process.exit(1);
    }
}

module.exports = connectToDB;
