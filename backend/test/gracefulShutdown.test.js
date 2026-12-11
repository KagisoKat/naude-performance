import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";

const fixturePath = fileURLToPath(
  new URL("./fixtures/shutdownServer.js", import.meta.url)
);

function startFixture(delayMs) {
  const child = spawn(process.execPath, [fixturePath], {
    env: {
      ...process.env,
      PORT: "0",
      TEST_REQUEST_DELAY_MS: String(delayMs)
    },
    stdio: ["ignore", "pipe", "pipe"]
  });

  const state = {
    child,
    output: "",
    ended: false,
    result: null
  };

  child.stdout.on("data", (chunk) => {
    state.output += chunk.toString();
  });

  child.stderr.on("data", (chunk) => {
    state.output += chunk.toString();
  });

  state.closed = new Promise((resolve) => {
    child.once("error", (error) => {
      state.result = { error };
    });

    child.once("close", (code, signal) => {
      state.ended = true;
      state.result = { ...state.result, code, signal };
      resolve(state.result);
    });
  });

  return state;
}

async function waitFor(state, predicate, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;

  while (!predicate()) {
    if (state.ended || Date.now() >= deadline) {
      throw new Error(`Child process did not reach expected state:\n${state.output}`);
    }

    await sleep(20);
  }
}

async function exerciseShutdown(delayMs, expectDeadline) {
  const state = startFixture(delayMs);
  let phase = "waiting for the fixture to start";
  const diagnostic = setTimeout(() => {
    console.error(`Shutdown test is still ${phase}. Child output:\n${state.output}`);
  }, 25_000);
  diagnostic.unref();

  try {
    await waitFor(state, () => /TEST_PORT=\d+/.test(state.output));

    const port = state.output.match(/TEST_PORT=(\d+)/)[1];

    // Capture rejection immediately so an interrupted request is handled.
    const request = fetch(
      `http://127.0.0.1:${port}/__shutdown_test`,
      { signal: AbortSignal.timeout(20_000) }
    ).then(
      async (response) => ({
        status: response.status,
        body: await response.text()
      })
    ).catch((error) => ({ error }));

    phase = "waiting for the request to start";
    await waitFor(state, () =>
      state.output.includes("TEST_REQUEST_STARTED")
    );

    assert.equal(state.child.kill("SIGTERM"), true);

    phase = "waiting for the child process to close";
    await waitFor(state, () => state.ended, 20_000);

    const result = await state.closed;
    phase = "waiting for the HTTP request to settle";
    const response = await request;

    assert.equal(result.error, undefined, state.output);
    assert.equal(result.signal, null, state.output);
    assert.ok(
      state.output.includes("SIGTERM received: starting graceful shutdown"),
      state.output
    );

    if (expectDeadline) {
      assert.equal(result.code, 1, state.output);
      assert.ok(
        state.output.includes("Shutdown deadline exceeded; forcing exit"),
        state.output
      );
      assert.ok(response.error, "The unfinished request should be interrupted");
      assert.ok(!state.output.includes("Graceful shutdown complete"));
    } else {
      assert.equal(response.error, undefined, state.output);
      assert.equal(response.status, 200);
      assert.equal(response.body, "Request completed");
      assert.equal(result.code, 0, state.output);

      const messages = [
        "HTTP server closed",
        "Session stores closed",
        "Database pool closed",
        "Graceful shutdown complete"
      ];

      let previous = -1;

      for (const message of messages) {
        const position = state.output.indexOf(message);
        assert.ok(position > previous, state.output);
        previous = position;
      }
    }
  } finally {
    phase = "cleaning up the child process";
    if (!state.ended) {
      state.child.kill("SIGKILL");
    }

    try {
      await state.closed;
    } finally {
      clearTimeout(diagnostic);
    }
  }
}

describe("Graceful shutdown", function () {
  this.timeout(30_000);

  before(function () {
    assert.equal(process.env.DB_NAME, "naude_test");
  });

  it("finishes an active request before exiting cleanly", async function () {
    await exerciseShutdown(1000, false);
  });

  it("forces a failed exit when the shutdown deadline expires", async function () {
    await exerciseShutdown(60_000, true);
  });
});
