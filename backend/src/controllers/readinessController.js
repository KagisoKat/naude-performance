import pool from "../config/db.js";

export function createReadinessHandler(
  checkDatabase = () =>
    pool.query({
      text: "SELECT 1",
      query_timeout: 1000
    })
) {
  return async function readiness(req, res) {
    res.set("Cache-Control", "no-store");

    try {
      await checkDatabase();

      return res.status(200).json({
        status: "success",
        database: "available"
      });
    } catch {
      return res.status(503).json({
        status: "error",
        database: "unavailable"
      });
    }
  };
}
