/* Python worker for Comega Code Runner.
 * Loads Pyodide lazily once and reuses it across runs with a fresh namespace
 * per execution. The main thread enforces the 5s execution timeout by
 * terminating this worker and recreating it for the next run. */
let pyodide = null;
let pyodideReady = null;

const PYODIDE_BASE = "https://cdn.jsdelivr.net/pyodide/v0.27.7/full/";
const MISSING_INPUT_SENTINEL = "__COMEGA_WAITING_FOR_INPUT__";
const WAITING_FOR_INPUT_MSG =
  "This program is waiting for input. Add it in the Input box and run again.";

async function loadPython() {
  if (pyodideReady) return pyodideReady;
  pyodideReady = (async () => {
    importScripts(PYODIDE_BASE + "pyodide.js");
    pyodide = await self.loadPyodide({ indexURL: PYODIDE_BASE });
    return pyodide;
  })();
  return pyodideReady;
}

/**
 * Strip Pyodide internal frames from a Python traceback so only user code
 * lines (<exec>) and the final exception line are shown.
 */
function cleanPythonTraceback(raw) {
  const text = String(raw || "").trim();
  if (!text) return "Runtime error";
  const lines = text.split("\n");
  const cleaned = [];
  let skipNextCodeLine = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*File\s+"/.test(line)) {
      const isInternal =
        line.includes("/lib/python") ||
        line.includes("_pyodide") ||
        line.includes("pyodide.asm") ||
        line.includes("importlib");
      if (isInternal) {
        skipNextCodeLine = true;
        continue;
      }
      skipNextCodeLine = false;
      cleaned.push(line.replace('File "<exec>"', "Line"));
      continue;
    }
    if (skipNextCodeLine) {
      // Skip the source line + caret belonging to the internal Pyodide frame
      if (/^\s+/.test(line) && !/^[A-Za-z_]\w*(Error|Exception|Warning|Exit):/.test(line.trim())) {
        continue;
      }
      skipNextCodeLine = false;
    }
    cleaned.push(line);
  }

  const result = cleaned.join("\n").trim();
  return result || text;
}

self.onmessage = async (event) => {
  const { id, code, stdin } = event.data || {};
  const stdout = [];
  const stderr = [];
  let execStarted = performance.now();
  let namespace = null;

  try {
    const py = await loadPython();
    self.postMessage({ id, type: "ready" });
    execStarted = performance.now();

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

    // Auto-load supported Pyodide packages (e.g. numpy, pandas) without blocking
    try {
      await py.loadPackagesFromImports(String(code || ""));
    } catch {
      // Ignore pre-load failure; import inside user code will report clearly if missing
    }

    namespace = py.globals.get("dict")();
    namespace.set("__name__", "__main__");
    const result = await py.runPythonAsync(String(code || ""), { globals: namespace });
    const execMs = performance.now() - execStarted;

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
    const missingPkg =
      /ModuleNotFoundError:\s*No module named\s+['"]([^'"]+)['"]/i.exec(rawMsg);

    let friendlyError;
    if (waitingForInput) {
      friendlyError = WAITING_FOR_INPUT_MSG;
    } else if (missingPkg) {
      friendlyError = `Package not available in browser runner: ${missingPkg[1]}`;
    } else {
      friendlyError = cleanPythonTraceback(rawMsg);
    }

    self.postMessage({
      id,
      type: "error",
      stdout: stdout.join("\n"),
      stderr: waitingForInput ? "" : stderr.join("\n"),
      error: friendlyError,
      execMs: performance.now() - execStarted,
    });
  } finally {
    if (namespace && typeof namespace.destroy === "function") {
      try {
        namespace.destroy();
      } catch {
        // Ignore cleanup errors
      }
    }
  }
};
