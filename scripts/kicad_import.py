#!/usr/bin/env python3
"""
Headless driver for importing LCSC parts into a KiCad project, reusing the
engine from the kicad-lcsc-manager plugin (github.com/hulryung/kicad-lcsc-manager)
so the AI skill and the KiCad GUI plugin share one import pipeline: same library
layout, staged writes, pin/pad checks, JLCPCB metadata, and sym/fp-lib-table
registration.

Invoked by the jlcpcb-skill-mcp `import_part_to_kicad` MCP tool — not meant to be
run by hand. Emits exactly one line to stdout prefixed with the marker
`__RESULT__` followed by a JSON object; engine logs go to stderr.

  python3 kicad_import.py --project <path> --lcsc C25804 [C7593 ...] \
      [--symbol] [--footprint] [--3d] [--overwrite] [--manager-path <dir>]
  python3 kicad_import.py --check [--manager-path <dir>]

If none of --symbol/--footprint/--3d are given, all three are imported.
Without --overwrite only what the library does not hold yet is written, so a
symbol or footprint edited since the first import is left alone.
"""
import argparse
import importlib.util
import inspect
import json
import logging
import os
import re
import sys
from pathlib import Path

MARKER = "__RESULT__"

# Engine releases this driver is written against. Older ones still import
# parts, but replace existing files and report less (see `engine.note`).
MIN_ENGINE = (0, 11, 0)

# Folder the Plugin and Content Manager unpacks the plugin into, under
# <KiCad documents>/<version>/3rdparty/plugins/. The package identifier is
# com.github.hulryung.kicad-lcsc-manager; KiCad replaces the dots.
PCM_DIRS = ("com_github_hulryung_kicad-lcsc-manager", "com_github_hulryung_lcsc_manager")


def _version_key(name: str):
    return tuple(int(n) for n in re.findall(r"\d+", name)) or (0,)


def _kicad_data_dirs(home: Path, env) -> list:
    """Per-version KiCad user data folders (they hold 3rdparty/ and plugins/),
    newest version first."""
    bases = []
    if env.get("KICAD_DOCUMENTS_HOME"):
        bases.append(Path(env["KICAD_DOCUMENTS_HOME"]))
    bases += [
        home / "Documents" / "KiCad",                       # macOS, Windows
        home / "OneDrive" / "Documents" / "KiCad",          # Windows with OneDrive
        Path(env.get("XDG_DATA_HOME") or home / ".local" / "share") / "kicad",  # Linux
        home / ".var" / "app" / "org.kicad.KiCad" / "data" / "kicad",           # Flatpak
    ]
    found = []
    for base in bases:
        try:
            versions = [d for d in base.iterdir() if d.is_dir() and re.fullmatch(r"\d+\.\d+", d.name)]
        except OSError:
            continue
        found += sorted(versions, key=lambda d: _version_key(d.name), reverse=True)
    return found


def manager_candidates(explicit=None, env=None, home=None) -> list:
    """Every place the engine may live, most specific first."""
    env = os.environ if env is None else env
    home = Path.home() if home is None else Path(home)
    here = Path(__file__).resolve().parent
    candidates = []
    if explicit:
        candidates.append(Path(explicit).expanduser())
    if env.get("KICAD_LCSC_MANAGER"):
        candidates.append(Path(env["KICAD_LCSC_MANAGER"]).expanduser())
    # A checkout next to this one, or in the usual development folders.
    candidates += [
        here.parent.parent / "kicad-lcsc-manager",
        home / "dev" / "kicad-lcsc-manager",
        home / "dev" / "kicad" / "kicad-lcsc-manager",
        home / "src" / "kicad-lcsc-manager",
    ]
    for data in _kicad_data_dirs(home, env):
        for name in PCM_DIRS:
            candidates.append(data / "3rdparty" / "plugins" / name)
        # A hand-assembled IPC plugin (KiCad 10 with the API server, KiCad 11).
        candidates.append(data / "plugins" / "lcsc-manager")
        candidates.append(data / "scripting" / "plugins" / "lcsc_manager")
    return candidates


def find_manager(explicit=None, env=None, home=None):
    """Locate the engine. Returns (package_dir, layout) or (None, None).

    `package_dir` is the folder holding the package's __init__.py. A checkout
    keeps it in plugins/lcsc_manager/; a Plugin and Content Manager install is
    the package itself, in a folder Python could not import by name.
    """
    for c in manager_candidates(explicit, env, home):
        for package in (c / "plugins" / "lcsc_manager", c / "lcsc_manager", c):
            if (package / "__init__.py").is_file() and (package / "library" / "library_manager.py").is_file():
                return package, ("checkout" if package.name == "lcsc_manager" else "installed")
    return None, None


def load_engine(package: Path):
    """Import the engine as `lcsc_manager` whatever its folder is called."""
    spec = importlib.util.spec_from_file_location(
        "lcsc_manager", package / "__init__.py", submodule_search_locations=[str(package)])
    module = importlib.util.module_from_spec(spec)
    sys.modules["lcsc_manager"] = module
    spec.loader.exec_module(module)
    return module


def engine_note(version: str):
    if _version_key(version)[:3] < MIN_ENGINE:
        return (f"kicad-lcsc-manager {version} is older than {'.'.join(map(str, MIN_ENGINE))}: "
                "an import replaces existing library files and reports no pin/pad check. "
                "Update the plugin in KiCad's Plugin and Content Manager.")
    return None


def emit(payload) -> None:
    print(MARKER + json.dumps(payload, ensure_ascii=False))


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--project", help="KiCad project file or directory")
    ap.add_argument("--lcsc", nargs="+", help="LCSC id(s), e.g. C25804")
    ap.add_argument("--symbol", action="store_true")
    ap.add_argument("--footprint", action="store_true")
    ap.add_argument("--3d", dest="model_3d", action="store_true")
    ap.add_argument("--overwrite", action="store_true")
    ap.add_argument("--manager-path", default=None)
    ap.add_argument("--check", action="store_true", help="only report where the engine is and its version")
    args = ap.parse_args()
    if not args.check and not (args.project and args.lcsc):
        ap.error("--project and --lcsc are required")

    # Keep stdout clean for the JSON result; route all logging to stderr and
    # quiet the engine's chatty INFO/DEBUG output.
    logging.basicConfig(level=logging.WARNING, stream=sys.stderr)

    package, layout = find_manager(args.manager_path)
    if package is None:
        emit({
            "ok": False,
            "error": "kicad-lcsc-manager not found. Install it from KiCad's Plugin and Content "
                     "Manager (https://github.com/hulryung/kicad-lcsc-manager) or set "
                     "KICAD_LCSC_MANAGER to its directory.",
        })
        return 2

    try:
        module = load_engine(package)
        from lcsc_manager.api.lcsc_api import LCSCAPIClient
        from lcsc_manager.library.library_manager import LibraryManager
    except Exception as e:  # noqa: BLE001
        emit({"ok": False, "error": f"failed to load the engine in {package}: {type(e).__name__}: {e}"})
        return 2
    for name in list(logging.root.manager.loggerDict):  # type: ignore[attr-defined]
        if name.startswith("lcsc_manager") or name in {
                "symbol_converter", "footprint_converter", "model_3d_converter", "library_manager"}:
            logging.getLogger(name).setLevel(logging.WARNING)

    version = str(getattr(module, "__version__", "unknown"))
    engine = {"version": version, "path": str(package), "layout": layout}
    note = engine_note(version) if version != "unknown" else None
    if note:
        engine["note"] = note
    if args.check:
        emit({"ok": True, "engine": engine, "python": sys.version.split()[0]})
        return 0

    project = Path(args.project).expanduser().resolve()
    if project.is_dir():
        pros = sorted(project.glob("*.kicad_pro"),
                      key=lambda p: (p.stem != project.name, p.name))
        if not pros:
            # The engine takes the library folder and the library tables from
            # the project file; without one they would land in two places.
            emit({"ok": False, "engine": engine,
                  "error": f"No .kicad_pro file in {project}. Open the schematic's project in KiCad "
                           "once (File → New Project if it has none) and pass that directory."})
            return 2
        project = pros[0]
    elif project.suffix != ".kicad_pro" or not project.is_file():
        emit({"ok": False, "engine": engine,
              "error": f"{project} is not a KiCad project directory or .kicad_pro file."})
        return 2

    want_all = not (args.symbol or args.footprint or args.model_3d)
    wanted = {
        "symbol": want_all or args.symbol,
        "footprint": want_all or args.footprint,
        "model_3d": want_all or args.model_3d,
    }

    api = LCSCAPIClient()
    lm = LibraryManager(project)
    fills_gaps = "missing_only" in inspect.signature(lm.import_component).parameters

    results = []
    for raw in args.lcsc:
        lcsc = raw.strip().upper()
        if lcsc and lcsc[0].isdigit():
            lcsc = "C" + lcsc
        entry = {"lcsc": lcsc, "success": False}
        try:
            existing = _existing(lm, lcsc)
            if existing is not None:
                entry["existing"] = existing
            # Without --overwrite, ask only for what the library lacks: the
            # engine replaces whatever it is asked to import.
            do = dict(wanted)
            if not args.overwrite and existing:
                do = {k: v and not existing.get(k) for k, v in wanted.items()}
                if not fills_gaps and existing.get("model_3d"):
                    do["model_3d"] = False
            if not any(do.values()):
                entry.update(success=True, status="already_present")
                results.append(entry)
                continue

            info = api.search_component(lcsc)
            if not info or not info.get("easyeda_data"):
                entry["error"] = "No symbol/footprint in EasyEDA's library for this part."
                results.append(entry)
                continue
            kwargs = {}
            if fills_gaps and not args.overwrite:
                kwargs["missing_only"] = True
            res = lm.import_component(
                easyeda_data=info["easyeda_data"],
                component_info=info,
                import_symbol=do["symbol"],
                import_footprint=do["footprint"],
                import_3d=do["model_3d"],
                **kwargs,
            )
            errors = [str(x) for x in res.get("errors") or []]
            entry["success"] = bool(res.get("success") or res.get("skipped")) and not errors
            entry["status"] = (
                "failed" if not entry["success"]
                else "already_present" if res.get("skipped")
                else "replaced" if args.overwrite and existing and any(existing.values())
                else "imported")
            entry["symbol"] = _stringify(res.get("symbol"))
            entry["footprint"] = _stringify(res.get("footprint"))
            entry["model_3d"] = _stringify(res.get("model_3d"))
            if errors:
                entry["error"] = "; ".join(errors)
            # What the engine found while converting: a missing model, pins
            # without pads, a library KiCad must reload.
            for key in ("warnings", "notifications"):
                notes = [str(x) for x in res.get(key) or []]
                if notes:
                    entry[key] = notes
            if res.get("validation"):
                entry["validation"] = str(res["validation"])
            if res.get("restart_required"):
                entry["restart_required"] = True
            # Useful metadata the engine already fetched.
            entry["mfr"] = info.get("manufacturer_part") or info.get("name")
            entry["package"] = info.get("package")
            entry["stock"] = info.get("stock")
        except Exception as e:  # noqa: BLE001 — one bad part must not abort the batch
            entry["error"] = f"{type(e).__name__}: {e}"
        results.append(entry)

    try:
        lib_info = lm.get_library_info()
    except Exception:  # noqa: BLE001
        lib_info = {}

    emit({
        "ok": any(r["success"] for r in results),
        "engine": engine,
        "project": str(project),
        "library": _jsonable(lib_info),
        "results": results,
    })
    return 0


def _existing(lm, lcsc):
    """What the libraries already hold for a part, or None when the engine
    cannot say (releases before find_existing)."""
    find = getattr(lm, "find_existing", None)
    if find is None:
        return None
    try:
        found = find(lcsc)
    except Exception:  # noqa: BLE001
        return None
    return {k: bool(found.get(k)) for k in ("symbol", "footprint", "model_3d")}


def _stringify(v):
    if v is None:
        return None
    if isinstance(v, dict):
        return {k: str(x) for k, x in v.items()}
    return str(v)


def _jsonable(v):
    try:
        json.dumps(v)
        return v
    except TypeError:
        return {k: str(x) for k, x in (v or {}).items()}


if __name__ == "__main__":
    sys.exit(main())
