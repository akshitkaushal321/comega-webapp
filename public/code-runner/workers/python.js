/* Python worker for Comega Code Runner.
 * Pyodide is fetched from a CDN the first time a run is requested; the main
 * thread enforces the 5s timeout by terminating this worker. */
let pyodide = null;
let pyodideReady = null;

const PYODIDE_BASE = "https://cdn.jsdelivr.net/pyodide/v0.27.7/full/";
const MISSING_INPUT_SENTINEL = "__COMEGA_WAITING_FOR_INPUT__";

async function loadPython() {
  if (pyodideReady) return pyodideReady;
  pyodideReady = (async () => {
    importScripts(PYODIDE_BASE + "pyodide.js");
    pyodide = await self.loadPyodide({ indexURL: PYODIDE_BASE });
    return pyodide;
  })();
  return pyodideReady;
}

self.onmessage = async (event) => {
  const { id, code, stdin } = event.data || {};
  const stdout = [];
  const stderr = [];
  const started = performance.now();
  try {
    const py = await loadPython();
    py.setStdout({ batched: (line) => stdout.push(line) });
    py.setStderr({ batched: (line) => stderr.push(line) });

    const rawStdin = String(stdin ?? "");
    const lines = rawStdin === "" ? [] : rawStdin.replace(/\r\n/g, "\n").split("\n");
    py.globals.set("__cr_lines", lines);
    await py.runPythonAsync(`
import builtins, io, sys

_cr_idx = 0
_cr_queue = list(__cr_lines)

def _cr_input(prompt=""):
    global _cr_idx
    if prompt:
        print(prompt, end="")
    if _cr_idx >= len(_cr_queue):
        raise EOFError("${MISSING_INPUT_SENTINEL}")
    val = _cr_queue[_cr_idx]
    _cr_idx += 1
    return val

builtins.input = _cr_input
sys.stdin = io.StringIO("\\n".join(_cr_queue))
`);

    const result = await py.runPythonAsync(code);
    const execMs = performance.now() - started;
    self.postMessage({
      id,
      type: "result",
      stdout: stdout.join("\n"),
      stderr: stderr.join("\n"),
      result: result === undefined || result === null ? null : String(result),
      execMs,
    });
  } catch (error) {
    const rawMsg = error && error.message ? error.message : String(error);
    const waitingForInput = rawMsg.includes(MISSING_INPUT_SENTINEL);
    self.postMessage({
      id,
      type: "error",
      stdout: stdout.join("\n"),
      stderr: waitingForInput ? "" : stderr.join("\n"),
      error: waitingForInput
        ? "Program is waiting for more input. Add it in the Input box and run again."
        : rawMsg,
      execMs: performance.now() - started,
    });
  }
};
