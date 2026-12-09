import http from "node:http";
import app from "../../src/app.js";

if (process.env.DB_NAME !== "naude_test") {
  throw new Error("Shutdown fixture requires DB_NAME=naude_test");
}

const delayMs = Number(process.env.TEST_REQUEST_DELAY_MS ?? "1000");

// Add a slow endpoint only in this separate test process.
// The production server's shutdown code remains unchanged.
app.listen = (...args) => {
  const server = http.createServer((req, res) => {
    if (req.url === "/__shutdown_test") {
      console.log("TEST_REQUEST_STARTED");

      setTimeout(() => {
        res.writeHead(200, { "Content-Type": "text/plain" });
        res.end("Request completed");
      }, delayMs);

      return;
    }

    app(req, res);
  });

  server.on("listening", () => {
    console.log(`TEST_PORT=${server.address().port}`);
  });

  return server.listen(...args);
};

await import("../../src/server.js");
