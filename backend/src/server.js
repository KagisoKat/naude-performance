import app from "./app.js";
import pool from "./config/db.js";
import { closeSessionStores } from "./config/session.js";

const PORT = process.env.PORT || 5000;
const SHUTDOWN_TIMEOUT_MS = 15_000;

const server = app.listen(PORT, "0.0.0.0", () => {
  console.log(`NAUDÉ API listening on port ${PORT}`);
});

let shuttingDown = false;

async function shutdown(signal) {
  if (shuttingDown) {
    return;
  }

  shuttingDown = true;
  console.log(`${signal} received: starting graceful shutdown`);

  const deadline = setTimeout(() => {
    console.error("Shutdown deadline exceeded; forcing exit");
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);

  deadline.unref();

  try {
    await new Promise((resolve, reject) => {
      server.close((error) => {
        if (error) {
          reject(error);
        } else {
          resolve();
        }
      });
    });

    console.log("HTTP server closed");

    await closeSessionStores();
    console.log("Session stores closed");

    await pool.end();
    console.log("Database pool closed");

    clearTimeout(deadline);
    process.exitCode = 0;
    console.log("Graceful shutdown complete");
  } catch (error) {
    console.error("Graceful shutdown failed:", error);
    process.exitCode = 1;
  }
}

process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});

process.on("SIGINT", () => {
  void shutdown("SIGINT");
});
