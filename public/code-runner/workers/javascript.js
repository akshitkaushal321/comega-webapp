/* JavaScript worker for Comega Code Runner. Console output and
 * readline() / input() / prompt() are captured; the main thread enforces 5s timeout. */
const WAITING_FOR_INPUT_MSG =
  "Program is waiting for more input. Add it in the Input box and run again.";

function format(value) {
  if (typeof value === "string") return value;
  if (value instanceof Error) return value.stack || String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

self.onmessage = (event) => {
  const { id, code, stdin } = event.data || {};
  const lines = [];
  const errors = [];
  const capture = (sink) => (...args) => sink.push(args.map(format).join(" "));
  const consoleShim = {
    log: capture(lines),
    info: capture(lines),
    warn: capture(errors),
    error: capture(errors),
    debug: capture(lines),
  };
  const rawStdin = String(stdin ?? "");
  const queue = rawStdin === "" ? [] : rawStdin.replace(/\r?\n/g, "\n").split("\n");
  let cursor = 0;
  const readNext = () => {
    if (cursor >= queue.length) {
      throw new Error(WAITING_FOR_INPUT_MSG);
    }
    return queue[cursor++];
  };
  const started = performance.now();
  try {
    const run = new Function("console", "readline", "input", "prompt", String(code || ""));
    const result = run(consoleShim, readNext, readNext, readNext);
    if (result !== undefined && result !== null) lines.push(format(result));
    self.postMessage({
      id,
      type: "result",
      stdout: lines.join("\n"),
      stderr: errors.join("\n"),
      result: result === undefined || result === null ? null : format(result),
      execMs: performance.now() - started,
    });
  } catch (error) {
    const msg = error && error.message ? error.message : String(error);
    const waiting = msg.includes(WAITING_FOR_INPUT_MSG);
    self.postMessage({
      id,
      type: "error",
      stdout: lines.join("\n"),
      stderr: waiting ? "" : errors.join("\n"),
      error: waiting ? WAITING_FOR_INPUT_MSG : (error && error.stack ? error.stack : msg),
      execMs: performance.now() - started,
    });
  }
};
