import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import http from "node:http";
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

  // Process exit and stdio closure are separate events. Wait for the process,
  // rather than allowing an open output stream to block cleanup indefinitely.
  state.exited = new Promise((resolve) => {
    child.once("error", (error) => {
      state.ended = true;
      state.result = { error };
      resolve(state.result);
    });

    child.once("exit", (code, signal) => {
      state.ended = true;
      state.result = { code, signal };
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

function startRequest(port) {
  let request;
  let deadline;

  const result = new Promise((resolve) => {
    request = http.get({
      hostname: "127.0.0.1",
      port,
      path: "/__shutdown_test",
      agent: false
    }, (response) => {
      let body = "";
      response.setEncoding("utf8");
      response.on("data", (chunk) => { body += chunk; });
      response.on("end", () => resolve({ status: response.statusCode, body }));
      response.on("error", (error) => resolve({ error }));
      response.on("aborted", () => resolve({ error: new Error("Response aborted") }));
    });

    request.on("error", (error) => resolve({ error }));
    deadline = setTimeout(() => {
      request.destroy(new Error("Test request deadline exceeded"));
    }, 20_000);
  }).finally(() => clearTimeout(deadline));

  return { result, destroy: () => request.destroy() };
}
async function exerciseShutdown(delayMs, expectDeadline) {
  const state = startFixture(delayMs);
  let request;
  let phase = "waiting for the fixture to start";
  const diagnostic = setTimeout(() => {
    console.error(`Shutdown test is still ${phase}. Child output:\n${state.output}`);
  }, 25_000);
  diagnostic.unref();

  try {
    await waitFor(state, () => /TEST_PORT=\d+/.test(state.output));

    const port = state.output.match(/TEST_PORT=(\d+)/)[1];

    request = startRequest(port);

    phase = "waiting for the request to start";
    await waitFor(state, () =>
      state.output.includes("TEST_REQUEST_STARTED")
    );

    assert.equal(state.child.kill("SIGTERM"), true);

    phase = "waiting for the child process to exit";
    await waitFor(state, () => state.ended, 20_000);

    const result = await state.exited;
    phase = "waiting for the HTTP request to settle";
    const response = await request.result;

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
    request?.destroy();
    let cleanupDeadline;

    try {
      if (!state.ended) {
        state.child.kill("SIGKILL");
      }

      await Promise.race([
        state.exited,
        new Promise((resolve, reject) => {
          cleanupDeadline = setTimeout(() => {
            reject(new Error(`Test child did not exit during cleanup:\n${state.output}`));
          }, 2000);
        })
      ]);
    } finally {
      clearTimeout(cleanupDeadline);
      clearTimeout(diagnostic);
      state.child.stdout.destroy();
      state.child.stderr.destroy();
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
