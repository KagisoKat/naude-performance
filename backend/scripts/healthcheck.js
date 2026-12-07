const port = process.env.PORT ?? "5000";

try {
  const response = await fetch(
    `http://127.0.0.1:${port}/api/health`,
    {
      signal: AbortSignal.timeout(3000),
      redirect: "error"
    }
  );

  if (response.status !== 200) {
    throw new Error(`Unexpected HTTP status: ${response.status}`);
  }

  const data = await response.json();

  if (data === null || Array.isArray(data) || data.status !== "success") {
    throw new Error("Unexpected API health response");
  }

  console.log("API health check passed");
} catch (error) {
  console.error(`API health check failed: ${error.message}`);
  process.exitCode = 1;
}
