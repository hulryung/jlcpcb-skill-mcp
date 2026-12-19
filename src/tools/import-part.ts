import { z } from "zod";
import { out } from "./schemas.js";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { clientRoots, err, errorMessage, ok } from "./common.js";
import { resolveExisting } from "../paths.js";

const MARKER = "__RESULT__";

/**
 * A Python 3 to run the driver with. The engine bundles its own libraries, so
 * any Python 3.9+ works: the one on PATH (`python3`, `python`, Windows' `py`),
 * else the interpreter KiCad itself ships.
 */
export function findPython(): { command: string; args: string[]; version: string } | null {
  const candidates: Array<[string, string[]]> = [];
  if (process.env.JLCPCB_PYTHON) candidates.push([process.env.JLCPCB_PYTHON, []]);
  candidates.push(["python3", []], ["python", []]);
  if (process.platform === "win32") {
    candidates.push(["py", ["-3"]]);
    const pf = process.env.ProgramFiles ?? "C:\\Program Files";
    for (const v of ["10.0", "9.0", "11.0"]) candidates.push([path.join(pf, "KiCad", v, "bin", "python.exe"), []]);
  } else if (process.platform === "darwin") {
    candidates.push([
      "/Applications/KiCad/KiCad.app/Contents/Frameworks/Python.framework/Versions/Current/bin/python3",
      [],
    ]);
  }
  for (const [command, args] of candidates) {
    try {
      const out = execFileSync(command, [...args, "--version"], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        timeout: 15000,
      });
      const m = /Python (3\.\d+(?:\.\d+)?)/.exec(out);
      if (m) return { command, args, version: m[1] };
    } catch {
      // try the next one
    }
  }
  return null;
}

/** What `kicad_import.py --check` reports about the kicad-lcsc-manager engine. */
export interface EngineInfo {
  version: string;
  path: string;
  layout: string;
  note?: string;
}

/** Run the driver and parse its one `__RESULT__` line. */
function runDriver<T>(py: { command: string; args: string[] }, driverArgs: string[], timeout: number): T | string {
  let stdout = "";
  try {
    stdout = execFileSync(py.command, [...py.args, ...driverArgs], {
      encoding: "utf8",
      timeout,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (e) {
    const eo = e as { stdout?: string; stderr?: string };
    stdout = eo.stdout ?? "";
    // The driver prints a __RESULT__ line even on handled errors; fall
    // through to parse it, else surface stderr.
    if (!stdout.includes(MARKER)) return `import driver failed: ${(eo.stderr ?? errorMessage(e)).slice(-800)}`;
  }
  const line = stdout
    .split("\n")
    .reverse()
    .find((l) => l.startsWith(MARKER));
  if (!line) return `import driver produced no result. Output: ${stdout.slice(0, 500)}`;
  return JSON.parse(line.slice(MARKER.length)) as T;
}

/** Where the engine is and which release it is, or why it cannot be used (for `doctor`). */
export function checkEngine(managerPath?: string): { ok: true; engine: EngineInfo; python: string } | { ok: false; error: string } {
  const script = driverPath();
  if (!script) return { ok: false, error: "scripts/kicad_import.py is missing from the installed package" };
  const py = findPython();
  if (!py) return { ok: false, error: "no Python 3 found (python3, python, py, or KiCad's bundled one)" };
  const args = [script, "--check", ...(managerPath ? ["--manager-path", managerPath] : [])];
  const res = runDriver<{ ok: boolean; error?: string; engine?: EngineInfo }>(py, args, 30000);
  if (typeof res === "string") return { ok: false, error: res };
  if (!res.ok || !res.engine) return { ok: false, error: res.error ?? "engine check failed" };
  return { ok: true, engine: res.engine, python: `${py.command} ${py.version}` };
}

interface ImportEntry {
  lcsc: string;
  success: boolean;
  status?: "imported" | "replaced" | "already_present" | "failed";
  error?: string;
  existing?: { symbol: boolean; footprint: boolean; model_3d: boolean };
  symbol?: unknown;
  footprint?: unknown;
  model_3d?: unknown;
  warnings?: string[];
  notifications?: string[];
  validation?: string;
  restart_required?: boolean;
}

/** Locate scripts/kicad_import.py whether running from dist/ or the bundled dist-plugin/. */
function driverPath(): string | null {
  const override = process.env.JLCPCB_KICAD_IMPORT_SCRIPT;
  if (override && existsSync(override)) return override;
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.join(here, "..", "scripts", "kicad_import.py"), // bundled: dist-plugin/../scripts
    path.join(here, "..", "..", "scripts", "kicad_import.py"), // built: dist/tools/../../scripts
    path.join(here, "..", "..", "..", "scripts", "kicad_import.py"),
  ];
  return candidates.find((c) => existsSync(c)) ?? null;
}

/**
 * import_part_to_kicad — turn an LCSC part number into a usable KiCad library
 * entry (symbol + footprint + 3D) by driving the kicad-lcsc-manager engine
 * headlessly, so a suggested part becomes usable in the design. The engine
 * fetches EasyEDA + JLCPCB data, converts, and registers the library in the
 * project's sym/fp-lib-table — the AI skill and the KiCad GUI plugin share one
 * import pipeline (same library layout and conventions).
 */
export function registerImportPart(server: McpServer): void {
  server.registerTool(
    "import_part_to_kicad",
    {
      title: "Import a part into a KiCad library",
      description:
        "Fetch an LCSC part's KiCad symbol, footprint, and 3D model (STEP + WRL) and add them to a KiCad project's libraries, registering them in the project's sym/fp-lib-table so the part is immediately usable. Only what the library lacks is written: a part imported earlier is reported as already_present and its (possibly edited) symbol and footprint are kept unless overwrite is true. Each result carries the engine's pin/pad comparison and warnings (no 3D model, pins without pads) — relay them. Reuses the kicad-lcsc-manager engine 0.11+ (github.com/hulryung/kicad-lcsc-manager), found in KiCad's plugin folder or via KICAD_LCSC_MANAGER. Requires Python 3 (KiCad's bundled one is used when none is on PATH) and a project with a .kicad_pro file. Run after picking parts with suggest_bom_parts / find_alternatives to make them usable in the schematic.",
      inputSchema: {
        lcsc: z
          .union([z.string(), z.array(z.string()).min(1)])
          .describe('LCSC part number(s), e.g. "C25804" or ["C25804","C7593"]'),
        project_dir: z
          .string()
          .describe(
            "KiCad project directory (or a .kicad_pro path) — must exist; prefer an absolute path. Library files are written under it (libs/lcsc/...) and registered in its lib tables.",
          ),
        include: z
          .array(z.enum(["symbol", "footprint", "model_3d"]))
          .optional()
          .describe("Which assets to import (default: all three)"),
        overwrite: z
          .boolean()
          .optional()
          .describe(
            "Replace the symbol, footprint and model the library already holds for this LCSC id, discarding edits made since (default false: only missing pieces are added)",
          ),
        manager_path: z
          .string()
          .optional()
          .describe("Path to a kicad-lcsc-manager checkout or installed plugin folder, if not auto-detected"),
      },
      ...out("importPart"),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (input) => {
      try {
        const ids = (Array.isArray(input.lcsc) ? input.lcsc : [input.lcsc])
          .map((s) => s.trim())
          .filter(Boolean);
        if (ids.length === 0) return err("No LCSC part numbers provided.");

        const script = driverPath();
        if (!script) {
          return err(
            "Import driver (scripts/kicad_import.py) not found in the installed package. Set JLCPCB_KICAD_IMPORT_SCRIPT to its path.",
          );
        }
        const py = findPython();
        if (!py) {
          return err(
            "Python 3 is required for import_part_to_kicad but was not found (tried python3, python, py and KiCad's bundled interpreter). Set JLCPCB_PYTHON to one.",
          );
        }

        // Same cwd-independent resolution as the KiCad readers: a relative
        // project_dir must not silently land in the server's own directory.
        const project = await resolveExisting(input.project_dir, clientRoots(server));
        if (!project.ok) {
          return err(`KiCad project not found: ${project.message.replace(/^File not found: /, "")}`);
        }
        const projectDir = project.path;

        const args = [script, "--project", projectDir, "--lcsc", ...ids];
        const include = input.include ?? [];
        if (include.includes("symbol")) args.push("--symbol");
        if (include.includes("footprint")) args.push("--footprint");
        if (include.includes("model_3d")) args.push("--3d");
        if (input.overwrite) args.push("--overwrite");
        if (input.manager_path) args.push("--manager-path", input.manager_path);

        const data = runDriver<{
          ok: boolean;
          error?: string;
          engine?: EngineInfo;
          project?: string;
          library?: Record<string, unknown>;
          results?: ImportEntry[];
        }>(py, args, 180000);
        if (typeof data === "string") return err(data);

        if (!data.ok && data.error) return err(data.error);

        const results = data.results ?? [];
        const count = (st: ImportEntry["status"]) => results.filter((r) => r.status === st).length;
        const written = count("imported") + count("replaced");
        const present = count("already_present");
        const failed = results.filter((r) => !r.success);
        const warned = results.filter((r) => (r.warnings?.length ?? 0) > 0);
        const assets = (input.include && input.include.length > 0
          ? input.include
          : ["symbol", "footprint", "model_3d"]
        )
          .map((a) => (a === "model_3d" ? "3D" : a))
          .join(" + ");
        const summary =
          `Imported ${written}/${results.length} part(s) into ${projectDir} (${assets}), registered in the project libraries` +
          (present ? ` — ${present} already present (kept; pass overwrite to replace)` : "") +
          (failed.length ? ` — ${failed.length} failed: ${failed.map((f) => f.lcsc).join(", ")}` : "") +
          (warned.length ? ` — warnings on ${warned.map((w) => w.lcsc).join(", ")}` : "");

        const nextSteps: string[] = [];
        if (results.some((r) => r.restart_required)) {
          nextSteps.push("Restart KiCad: the running session will not see the newly registered library until then.");
        } else if (written > 0) {
          nextSteps.push(
            "Reopen the project in KiCad (or Preferences → Manage Libraries) — the imported symbols/footprints are ready to place.",
          );
        }
        if (results.some((r) => r.notifications?.some((n) => /Update placed footprints/i.test(n)))) {
          nextSteps.push("A 3D model was linked to an existing footprint: update placed footprints from the library to see it.");
        }
        if (warned.length > 0) {
          nextSteps.push("Check the warnings (pin/pad mismatches, missing 3D models) against the datasheet before placing the part.");
        }
        if (data.engine?.note) nextSteps.push(data.engine.note);

        return ok(summary, {
          project: data.project,
          engine: data.engine,
          library: data.library,
          results,
          nextSteps,
        });
      } catch (e) {
        return err(`import_part_to_kicad failed: ${errorMessage(e)}`);
      }
    },
  );
}
