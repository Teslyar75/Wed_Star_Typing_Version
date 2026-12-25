/* Python ученика выполняется здесь — в отдельном потоке его браузера, а не на сервере.
 * Страница убивает поток, если код завис. */
const BASE = "https://cdn.jsdelivr.net/pyodide/v314.0.8/full/";
let ready = null;

async function boot(harness) {
  const { loadPyodide } = await import(/* @vite-ignore */ BASE + "pyodide.mjs");
  const py = await loadPyodide({ indexURL: BASE });
  py.FS.writeFile("py_harness.py", harness);
  py.runPython("import sys; sys.path.insert(0, '.'); import json, py_harness");
  return py;
}

self.onmessage = async ({ data }) => {
  try {
    ready ??= boot(data.harness);
    const py = await ready;
    if (data.packages.length) await py.loadPackage(data.packages);
    self.postMessage({ type: "started" });
    py.globals.set("_job", JSON.stringify(data.job));
    const text = py.runPython("json.dumps(py_harness.run_job(json.loads(_job)), ensure_ascii=False)");
    self.postMessage({ type: "result", result: JSON.parse(text) });
  } catch (error) {
    ready = null;
    self.postMessage({ type: "failed", message: String(error) });
  }
};
