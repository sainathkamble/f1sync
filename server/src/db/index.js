import mongoose from "mongoose";

let connectionPromise;

const connectDB = async () => {
    if (mongoose.connection.readyState === 1) {
        return mongoose.connection;
    }

    const uri = process.env.MONGODB_URI;
    if (!uri) {
        throw new Error("MONGODB_URI environment variable is required");
    }

    if (!connectionPromise) {
        connectionPromise = mongoose.connect(uri)
            .then((connectionInstance) => {
                console.log(`\n MongoDB connected !! DB HOST: ${connectionInstance.connection.host}`);
                return connectionInstance;
            })
            .catch((error) => {
                connectionPromise = undefined;
                throw error;
            });
    }

    return connectionPromise;
}

export default connectDB;