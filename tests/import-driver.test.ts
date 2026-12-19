/**
 * scripts/kicad_import.py against a stand-in for the kicad-lcsc-manager
 * engine: finding it in a checkout and in KiCad's plugin folder (where the
 * package folder has a name Python cannot import), and the "only what is
 * missing" default. No network; skipped when no Python 3 is available.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { checkEngine, findPython } from "../src/tools/import-part.js";

const py = findPython();
const script = path.resolve("scripts/kicad_import.py");
let root: string;

/** A minimal engine: records what it was asked to import in a JSON file. */
function fakeEngine(dir: string, version: string, modern: boolean): void {
  mkdirSync(path.join(dir, "api"), { recursive: true });
  mkdirSync(path.join(dir, "library"), { recursive: true });
  writeFileSync(path.join(dir, "__init__.py"), `__version__ = "${version}"\n`);
  writeFileSync(path.join(dir, "api", "__init__.py"), "");
  writeFileSync(path.join(dir, "library", "__init__.py"), "");
  writeFileSync(
    path.join(dir, "api", "lcsc_api.py"),
    `class LCSCAPIClient:
    def search_component(self, lcsc):
        if lcsc == "C404":
            return None
        return {"lcsc_id": lcsc, "easyeda_data": {"x": 1}, "manufacturer_part": "MPN-" + lcsc, "package": "0603", "stock": 5}
`,
  );
  writeFileSync(
    path.join(dir, "library", "library_manager.py"),
    `import json
from pathlib import Path

class LibraryManager:
    def __init__(self, project):
        self.state = Path(project).parent / "state.json"
        self.held = json.loads(self.state.read_text()) if self.state.exists() else {}

    def find_existing(self, lcsc, symbol_ids=None):
        return {k: k in self.held.get(lcsc, []) for k in ("symbol", "footprint", "model_3d")}

    def import_component(self, easyeda_data, component_info, import_symbol=True, import_footprint=True, import_3d=True${modern ? ", *, missing_only=False" : ""}):
        lcsc = component_info["lcsc_id"]
        asked = [k for k, v in (("symbol", import_symbol), ("footprint", import_footprint), ("model_3d", import_3d)) if v]
        self.held[lcsc] = sorted(set(self.held.get(lcsc, [])) | set(asked))
        self.state.write_text(json.dumps(self.held))
        return {"success": True, "errors": [], "symbol": "S" if import_symbol else None,
                "footprint": "F" if import_footprint else None, "model_3d": None,
                "warnings": ["Pins without pads: 3"] if lcsc == "C7" else [],
                "validation": "Distinct numbers: 2 pins, 2 pads", "asked": asked,
                "restart_required": lcsc == "C8"}

    def get_library_info(self):
        return {"base_path": "libs"}
`,
  );
}

function run(args: string[]): any {
  let out: string;
  try {
    out = execFileSync(py!.command, [...py!.args, script, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch (e) {
    out = (e as { stdout: string }).stdout;
  }
  const line = out.split("\n").find((l) => l.startsWith("__RESULT__"))!;
  return JSON.parse(line.slice("__RESULT__".length));
}

describe.skipIf(!py)("kicad_import.py", () => {
  let checkout: string;
  let pcm: string;
  let old: string;
  let project: string;

  beforeAll(() => {
    root = realpathSync(mkdtempSync(path.join(tmpdir(), "jlc-import-")));
    checkout = path.join(root, "kicad-lcsc-manager");
    fakeEngine(path.join(checkout, "plugins", "lcsc_manager"), "0.12.0", true);
    pcm = path.join(root, "Documents", "KiCad", "10.0", "3rdparty", "plugins", "com_github_hulryung_kicad-lcsc-manager");
    fakeEngine(pcm, "0.12.0", true);
    old = path.join(root, "old");
    fakeEngine(path.join(old, "lcsc_manager"), "0.9.2", false);
    project = path.join(root, "board");
    mkdirSync(project);
    writeFileSync(path.join(project, "board.kicad_pro"), "{}");
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it("finds a checkout and reports its version", () => {
    const r = run(["--check", "--manager-path", checkout]);
    expect(r).toMatchObject({ ok: true, engine: { version: "0.12.0", layout: "checkout" } });
    expect(r.engine.note).toBeUndefined();
  });

  it("loads the plugin from KiCad's plugin folder, whose name is not importable", () => {
    const r = run(["--check", "--manager-path", pcm]);
    expect(r).toMatchObject({ ok: true, engine: { version: "0.12.0", layout: "installed", path: pcm } });
  });

  it("looks in every KiCad version's plugin folder under the home directory, newest first", () => {
    mkdirSync(path.join(root, "Documents", "KiCad", "9.0"), { recursive: true });
    const code =
      `import sys, json; sys.path.insert(0, ${JSON.stringify(path.dirname(script))}); import kicad_import as k; ` +
      `from pathlib import Path; print(json.dumps([str(c) for c in k.manager_candidates(None, env={}, home=Path(${JSON.stringify(root)}))]))`;
    const list: string[] = JSON.parse(execFileSync(py!.command, [...py!.args, "-c", code], { encoding: "utf8" }));
    const v9 = pcm.replace(`${path.sep}10.0${path.sep}`, `${path.sep}9.0${path.sep}`);
    expect(list).toContain(pcm);
    expect(list).toContain(v9);
    expect(list.indexOf(pcm)).toBeLessThan(list.indexOf(v9));
  });

  it("warns about an engine older than 0.11", () => {
    const r = run(["--check", "--manager-path", old]);
    expect(r.engine.note).toContain("older than 0.11.0");
  });

  it("checkEngine reports the same to doctor", () => {
    const r = checkEngine(checkout);
    expect(r.ok && r.engine.version).toBe("0.12.0");
    expect(checkEngine(path.join(root, "nowhere-" + Date.now())).ok).toBeTypeOf("boolean");
  });

  it("imports, then leaves what the library already holds alone", () => {
    const base = ["--project", project, "--manager-path", checkout];
    const first = run([...base, "--lcsc", "C1", "25804", "--symbol", "--footprint"]);
    expect(first.results.map((r: any) => [r.lcsc, r.status])).toEqual([
      ["C1", "imported"],
      ["C25804", "imported"],
    ]);
    expect(first.project).toBe(path.join(project, "board.kicad_pro"));

    // Same request again: nothing to do, and the engine is not even asked.
    expect(run([...base, "--lcsc", "C1", "--symbol", "--footprint"]).results[0]).toMatchObject({
      success: true,
      status: "already_present",
    });

    // All three now: only the missing 3D model is requested.
    const gap = run([...base, "--lcsc", "C1"]);
    expect(gap.results[0]).toMatchObject({ status: "imported", symbol: null, footprint: null });
    expect(gap.results[0].existing).toEqual({ symbol: true, footprint: true, model_3d: false });

    const again = run([...base, "--lcsc", "C1", "--overwrite"]);
    expect(again.results[0]).toMatchObject({ status: "replaced", symbol: "S", footprint: "F" });
  });

  it("passes on warnings, the pin/pad comparison and a pending restart", () => {
    const r = run(["--project", project, "--manager-path", checkout, "--lcsc", "C7", "C8", "C404"]);
    const by = Object.fromEntries(r.results.map((x: any) => [x.lcsc, x]));
    expect(by.C7.warnings).toEqual(["Pins without pads: 3"]);
    expect(by.C7.validation).toContain("2 pins, 2 pads");
    expect(by.C8.restart_required).toBe(true);
    expect(by.C404).toMatchObject({ success: false });
    expect(r.ok).toBe(true);
  });

  it("refuses a directory with no project file instead of scattering libraries", () => {
    const bare = path.join(root, "bare");
    mkdirSync(bare);
    const r = run(["--project", bare, "--manager-path", checkout, "--lcsc", "C1"]);
    expect(r.ok).toBe(false);
    expect(r.error).toContain("No .kicad_pro");
  });
});
