import { app } from "../src/app.js";
import connectDB from "../src/db/index.js";

export default async function handler(req, res) {
  try {
    await connectDB();
    return app(req, res);
  } catch (error) {
    console.error("[API] Request initialization failed:", error);
    return res.status(503).json({ message: "Service unavailable" });
  }
}
