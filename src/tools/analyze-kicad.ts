import { z } from "zod";
import { out } from "./schemas.js";
import path from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { READ_ONLY_LOCAL, clientRoots, err, lineBrief, loadBomLinesFromFile, ok } from "./common.js";

export function registerAnalyzeKicad(server: McpServer): void {
  server.registerTool(
    "analyze_kicad",
    {
      title: "Analyze KiCad schematic / BOM",
      description:
        "Parse a KiCad schematic (.kicad_sch, KiCad 6-10) or a KiCad BOM CSV export (.csv) and return grouped BOM lines: references, quantity per board, value, JLC-style package derived from the footprint, component class, any pre-assigned LCSC part numbers, and DNP flags. Hierarchical sheets are followed automatically: sheet files referenced by the schematic are resolved relative to it, parsed recursively (each file once), and merged into the BOM; missing sheet files are skipped with a warning. Power symbols and #-references are excluded. KiCad 10 design variants are listed under 'variants'; pass one as variant to get that build's BOM. Run this first to understand a design, then pass the same path to suggest_bom_parts for part suggestions.",
      inputSchema: {
        path: z
          .string()
          .describe(
            "Path to a .kicad_sch schematic, a BOM .csv export, or a KiCad project directory / .kicad_pro (its root schematic is used). Prefer an absolute path; relative paths are tried against the server's working directory, $JLCPCB_PROJECT_DIR and the client's workspace roots."
          ),
        variant: z
          .string()
          .optional()
          .describe(
            "KiCad 10 design variant to apply (its per-part DNP, in-BOM and field overrides). Omit for the base design. analyze_kicad lists the names a schematic defines.",
          ),
      },
      ...out("analyzeKicad"),
      annotations: READ_ONLY_LOCAL,
    },
    async ({ path: inputPath, variant }) => {
      const loaded = await loadBomLinesFromFile(inputPath, clientRoots(server), variant);
      if (!loaded.ok) return err(loaded.message);
      const { file, components, lines, warnings, variants } = loaded;
      const preassigned = lines.filter((l) => l.lcsc).length;
      const dnp = lines.filter((l) => l.dnp).length;
      const extras = [
        preassigned > 0 ? `${preassigned} with LCSC pre-assigned` : null,
        dnp > 0 ? `${dnp} DNP` : null,
        loaded.variant
          ? `variant ${loaded.variant}`
          : variants.length > 0
            ? `base design; variants: ${variants.join(", ")}`
            : null,
        // hierarchical-sheet info/warnings surfaced in the text output
        ...warnings,
      ].filter(Boolean);
      return ok(
        `${lines.length} BOM line${lines.length === 1 ? "" : "s"} (${components.length} components) from ${path.basename(file)}${extras.length ? ` — ${extras.join(", ")}` : ""}`,
        {
          file,
          componentCount: components.length,
          ...(variants.length > 0 ? { variants } : {}),
          ...(loaded.variant ? { variant: loaded.variant } : {}),
          warnings,
          lines: lines.map(lineBrief),
        }
      );
    }
  );
}
