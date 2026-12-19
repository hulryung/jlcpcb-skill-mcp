/**
 * The part-selection doctrine, exposed to clients that have no skill system:
 * as MCP resources (jlcpcb://guide/...) and as MCP prompts. The text is the
 * same SKILL.md that skill-aware clients load, read from the installed
 * package, so there is one source of truth.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

const SKILL_DIR = path.join("skills", "jlcpcb-parts");

/** Locate the package root from dist/ (built), dist-plugin/ (bundle) or src/ (tsx, tests). */
export function packageRoot(): string | null {
  const here = path.dirname(fileURLToPath(import.meta.url));
  for (const up of ["..", path.join("..", ".."), "."]) {
    const root = path.resolve(here, up);
    if (existsSync(path.join(root, SKILL_DIR, "SKILL.md"))) return root;
  }
  return null;
}

export function skillSourceDir(): string | null {
  const root = packageRoot();
  return root ? path.join(root, SKILL_DIR) : null;
}

function stripFrontmatter(text: string): string {
  return text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "").trimStart();
}

/** Used when the skill files are not shipped next to the server binary. */
const FALLBACK_GUIDE = `# JLCPCB Part Selection (condensed)

Tiers: basic = no loading fee; preferred = fee waived on Economic PCBA;
extended = $3 per unique part per order. Rank by tier first, then stock
(>= 5x the production need), then unit price at the quantity actually needed.

Workflow: analyze_kicad -> suggest_bom_parts -> resolve needs_review (get_part,
find_alternatives) and no_match (search_passives, search_parts) lines ->
estimate_assembly_cost -> present a BOM table (Ref, Qty, Value/MPN, LCSC, Tier,
Stock, Unit$, Line$, Why), a cost summary and a risk list.

Always verify IC and connector matches (full MPN + package) against the
datasheet, name a backup for critical parts, and tell the user to re-check
stock right before ordering. Never pick part numbers from memory.`;

export function selectionGuide(): string {
  const dir = skillSourceDir();
  if (dir) {
    try {
      return stripFrontmatter(readFileSync(path.join(dir, "SKILL.md"), "utf8"));
    } catch {
      // fall through
    }
  }
  return FALLBACK_GUIDE;
}

export function heuristicsGuide(): string | null {
  const dir = skillSourceDir();
  if (!dir) return null;
  try {
    return readFileSync(path.join(dir, "references", "heuristics.md"), "utf8");
  } catch {
    return null;
  }
}

export const GUIDE_URI = "jlcpcb://guide/part-selection";
export const HEURISTICS_URI = "jlcpcb://guide/heuristics";

export function registerGuide(server: McpServer): void {
  server.registerResource(
    "part-selection-guide",
    GUIDE_URI,
    {
      title: "JLCPCB part-selection guide",
      description:
        "Selection doctrine for JLCPCB assembly: tiers and loading fees, ranking order, per-component guidance, the tool workflow and the BOM output format. Read before presenting part suggestions.",
      mimeType: "text/markdown",
    },
    async (uri) => ({ contents: [{ uri: uri.href, mimeType: "text/markdown", text: selectionGuide() }] }),
  );

  const heuristics = heuristicsGuide();
  if (heuristics !== null) {
    server.registerResource(
      "part-selection-heuristics",
      HEURISTICS_URI,
      {
        title: "JLCPCB part-selection heuristics (reference)",
        description:
          "Detailed reference: Economic vs Standard PCBA triggers, E-series substitution rules, capacitor derating, package guidance.",
        mimeType: "text/markdown",
      },
      async (uri) => ({ contents: [{ uri: uri.href, mimeType: "text/markdown", text: heuristics }] }),
    );
  }

  server.registerPrompt(
    "pick_parts",
    {
      title: "Pick JLCPCB parts for a board",
      description:
        "Select JLCPCB/LCSC parts for a KiCad schematic or BOM with assembly cost in mind, following the part-selection guide.",
      argsSchema: {
        path: z
          .string()
          .optional()
          .describe("Absolute path to the .kicad_sch, BOM .csv or KiCad project directory"),
        board_qty: z.string().optional().describe("Number of boards to assemble (default 10)"),
      },
    },
    ({ path: p, board_qty }) => {
      const target = p?.trim()
        ? `the design at \`${p.trim()}\``
        : "the KiCad design in this workspace (find the root .kicad_sch or BOM .csv and use its absolute path)";
      const qty = board_qty?.trim() ? board_qty.trim() : "10 (confirm with me if that matters)";
      return {
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text:
                `Pick JLCPCB assembly parts for ${target}. Board quantity: ${qty}.\n\n` +
                "Use the jlcpcb-parts tools and follow this guide exactly — workflow, ranking order and output format:\n\n" +
                selectionGuide(),
            },
          },
        ],
      };
    },
  );

  server.registerPrompt(
    "find_substitute",
    {
      title: "Find a substitute for a JLCPCB part",
      description:
        "Find a cheaper-to-assemble or better-stocked drop-in replacement for one LCSC part.",
      argsSchema: {
        lcsc: z.string().describe('LCSC part number to replace, e.g. "C51118"'),
        reason: z
          .string()
          .optional()
          .describe('Why it needs replacing, e.g. "out of stock", "extended fee", "too expensive"'),
      },
    },
    ({ lcsc, reason }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text:
              `Find a drop-in substitute for LCSC part ${lcsc.trim()}` +
              (reason?.trim() ? ` (${reason.trim()})` : "") +
              ".\n\n" +
              "1. get_part on it to read its specs, package, tier, stock and price breaks.\n" +
              "2. find_alternatives to list same-spec candidates; prefer basic, then preferred, then extended tier, with stock well above the need.\n" +
              "3. For ICs and connectors verify the full MPN, pinout and package against the datasheet — say so explicitly if you could not.\n" +
              "4. Present the top 2-3 options in a table (LCSC, MPN, package, tier, stock, unit price) with the trade-off of each, and recommend one.\n" +
              'A part reported as "stock unknown" is unconfirmed, not out of stock — flag it for a manual check.',
          },
        },
      ],
    }),
  );
}
