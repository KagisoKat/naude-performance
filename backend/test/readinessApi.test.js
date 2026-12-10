import assert from "node:assert/strict";
import express from "express";
import request from "supertest";

import app from "../src/app.js";
import pool from "../src/config/db.js";
import { closeSessionStores } from "../src/config/session.js";
import { createReadinessHandler } from "../src/controllers/readinessController.js";

describe("API readiness", function () {
  before(async function () {
    assert.equal(process.env.DB_NAME, "naude_test");

    const result = await pool.query(
      "SELECT current_database() AS database_name"
    );

    assert.equal(result.rows[0].database_name, "naude_test");
  });

  after(async function () {
    try {
      await closeSessionStores();
    } finally {
      await pool.end();
    }
  });

  it("reports ready when the database query succeeds", async function () {
    const response = await request(app)
      .get("/api/ready")
      .expect(200);

    assert.deepEqual(response.body, {
      status: "success",
      database: "available"
    });

    assert.equal(response.headers["cache-control"], "no-store");
    assert.equal(response.headers["set-cookie"], undefined);
  });

  it("reports unavailable without exposing database errors", async function () {
    const testApp = express();
    let attempts = 0;

    testApp.get(
      "/api/ready",
      createReadinessHandler(async () => {
        attempts += 1;
        throw new Error("Sensitive database connection details");
      })
    );

    const response = await request(testApp)
      .get("/api/ready")
      .expect(503);

    assert.equal(attempts, 1);

    assert.deepEqual(response.body, {
      status: "error",
      database: "unavailable"
    });

    assert.equal(response.headers["cache-control"], "no-store");
    assert.ok(!response.text.includes("Sensitive"));
  });

  it("keeps the existing liveness endpoint available", async function () {
    const response = await request(app)
      .get("/api/health")
      .expect(200);

    assert.equal(response.body.status, "success");
  });

  it("returns 503 when the database query exceeds its timeout", async function () {
    this.timeout(6000);

    const originalQuery = pool.query;
    let slowQueryUsed = false;

    pool.query = function (config, ...args) {
      if (config?.text === "SELECT 1") {
        slowQueryUsed = true;

        return originalQuery.call(
          this,
          { ...config, text: "SELECT pg_sleep(3)" },
          ...args
        );
      }

      return originalQuery.call(this, config, ...args);
    };

    try {
      const started = performance.now();

      const response = await request(app)
        .get("/api/ready")
        .timeout({ deadline: 4500 })
        .expect(503);

      const elapsed = performance.now() - started;

      assert.equal(slowQueryUsed, true);
      assert.deepEqual(response.body, {
        status: "error",
        database: "unavailable"
      });
      assert.equal(response.headers["cache-control"], "no-store");
      assert.ok(
        elapsed < 2800,
        `Query timeout responded too slowly: ${Math.round(elapsed)}ms`
      );
    } finally {
      pool.query = originalQuery;
    }
  });
});
