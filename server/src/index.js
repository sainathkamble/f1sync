import "dotenv/config"
import dotenv from "dotenv"
import connectDB from "./db/index.js";
import { startHttpServer } from "./app.js";
import { startLiveTimingForwarder } from "./controller/livetiming.controller.js";

dotenv.config({
    path: './.env'
})

connectDB()
  .then(async () => {
    await startHttpServer();
    startLiveTimingForwarder();
  })
  .catch((err) => {
    console.error("[Server] Startup failed:", err);
    process.exit(1);
  });