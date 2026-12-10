import assert from "node:assert/strict";
import net from "node:net";
import request from "supertest";

describe("Readiness connection timeout", function () {
  this.timeout(10_000);

  const sockets = new Set();
  let fakeDatabase;
  let app;
  let pool;
  let closeSessionStores;

  before(async function () {
    assert.equal(process.env.DB_NAME, "naude_test");

    fakeDatabase = net.createServer((socket) => {
      sockets.add(socket);
      socket.on("error", () => {});
      socket.on("close", () => sockets.delete(socket));

      // Accept the connection, but never answer PostgreSQL messages.
      socket.on("data", () => {});
    });

    await new Promise((resolve, reject) => {
      fakeDatabase.once("error", reject);
      fakeDatabase.listen(0, "127.0.0.1", resolve);
    });

    const originalHost = process.env.DB_HOST;
    const originalPort = process.env.DB_PORT;

    try {
      process.env.DB_HOST = "127.0.0.1";
      process.env.DB_PORT = String(fakeDatabase.address().port);

      // Load the real application only after selecting the fake database.
      ({ default: app } = await import("../src/app.js"));
      ({ default: pool } = await import("../src/config/db.js"));
      ({ closeSessionStores } = await import("../src/config/session.js"));
    } finally {
      if (originalHost === undefined) {
        delete process.env.DB_HOST;
      } else {
        process.env.DB_HOST = originalHost;
      }

      if (originalPort === undefined) {
        delete process.env.DB_PORT;
      } else {
        process.env.DB_PORT = originalPort;
      }
    }
  });

  after(async function () {
    try {
      if (closeSessionStores) {
        await closeSessionStores();
      }
    } finally {
      for (const socket of sockets) {
        socket.destroy();
      }

      try {
        if (pool) {
          await pool.end();
        }
      } finally {
        if (fakeDatabase?.listening) {
          await new Promise((resolve, reject) => {
            fakeDatabase.close((error) => {
              if (error) {
                reject(error);
              } else {
                resolve();
              }
            });
          });
        }
      }
    }
  });

  it("returns 503 when the database connection handshake stalls", async function () {
    const started = performance.now();

    const response = await request(app)
      .get("/api/ready")
      .timeout({ deadline: 6000 })
      .expect(503);

    const elapsed = performance.now() - started;

    assert.deepEqual(response.body, {
      status: "error",
      database: "unavailable"
    });

    assert.equal(response.headers["cache-control"], "no-store");
    assert.ok(
      elapsed < 5500,
      `Readiness took too long: ${Math.round(elapsed)}ms`
    );
  });
});
