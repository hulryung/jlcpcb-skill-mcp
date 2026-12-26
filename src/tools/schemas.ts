/**
 * Output schemas for the tools' structured results (MCP `outputSchema` /
 * `structuredContent`, spec 2025-06-18 and later). A client that understands
 * structured output gets typed JSON it can validate; every other client still
 * reads the same JSON from the text block.
 *
 * Objects are open (`passthrough`): the schemas name the fields a caller can
 * rely on, and a result may carry more.
 */
import { z } from "zod";
import { COMPONENT_CLASSES, structuredOutputEnabled } from "./common.js";

const obj = <T extends z.ZodRawShape>(shape: T) => z.object(shape).passthrough();

const tier = z.enum(["basic", "preferred", "extended"]).describe("JLCPCB assembly tier; only extended carries the $3 loading fee");
const usd = z.number().nullable().describe("USD; null when the source gave no price");
const stock = z.number().describe("Units in stock; 0 with stockUnknown=true means unreported, not out of stock");
const stockUnknown = z.boolean().optional().describe("True when the data source returned no stock figure");

const partBrief = obj({
  lcsc: z.string().describe('LCSC part number, e.g. "C25804"'),
  mfr: z.string().describe("Manufacturer part number"),
  description: z.string().optional(),
  package: z.string(),
  tier,
  stock,
  stockUnknown,
  unitPrice: usd.optional(),
  productUrl: z.string().optional(),
});

const candidate = partBrief.extend({
  score: z.number().optional().describe("Ranking score, higher is better"),
  unitPriceAtQty: usd.optional().describe("Unit price at the quantity this order needs"),
  lineCost: usd.optional(),
  reasons: z.array(z.string()).optional(),
  warnings: z.array(z.string()).optional(),
});

const bomLine = obj({
  references: z.array(z.string()),
  qtyPerBoard: z.number(),
  value: z.string(),
  package: z.string().optional(),
  class: z.enum(COMPONENT_CLASSES),
  lcsc: z.string().optional().describe("LCSC number already assigned in the schematic"),
  dnp: z.boolean().optional(),
});

const cost = obj({
  boardQty: z.number(),
  componentCostTotal: z.number(),
  loadingFees: z.number().describe("$3 per unique extended part"),
  uniqueParts: z.number(),
  basicCount: z.number(),
  preferredCount: z.number(),
  extendedCount: z.number(),
  total: z.number(),
  perBoard: z.number(),
});

export const OUT = {
  searchParts: obj({ query: z.string(), parts: z.array(partBrief) }),

  searchPassives: obj({
    kind: z.string(),
    value: z.string(),
    parts: z.array(partBrief),
  }),

  getPart: partBrief.extend({
    priceBreaks: z
      .array(obj({ qFrom: z.number(), qTo: z.number().nullable(), price: z.number() }))
      .optional()
      .describe("Quantity price breaks, ascending"),
    attributes: z.record(z.string(), z.string()).optional(),
  }),

  findAlternatives: obj({ target: partBrief, alternatives: z.array(candidate) }),

  analyzeKicad: obj({
    file: z.string(),
    componentCount: z.number(),
    variants: z.array(z.string()).optional().describe("KiCad 10 design variants the schematic defines"),
    variant: z.string().optional().describe("The variant that was applied"),
    warnings: z.array(z.string()),
    lines: z.array(bomLine),
  }),

  suggestBomParts: obj({
    file: z.string().optional(),
    variant: z.string().optional(),
    variants: z.array(z.string()).optional(),
    boardQty: z.number(),
    lines: z.array(
      obj({
        line: bomLine,
        status: z.enum(["matched", "needs_review", "no_match", "preassigned", "skipped_dnp"]),
        chosen: candidate.optional(),
        alternatives: z.array(candidate).optional().describe("Compact output: up to two runners-up"),
        candidates: z.array(candidate).optional().describe('detail "full": every ranked candidate'),
        notes: z.array(z.string()),
      }),
    ),
    cost,
    notes: z.array(z.string()),
  }),

  estimateAssemblyCost: obj({
    boardQty: z.number(),
    parts: z.array(
      obj({
        lcsc: z.string(),
        mfr: z.string(),
        tier,
        stock,
        stockUnknown,
        qtyPerBoard: z.number(),
        needed: z.number(),
        unitPriceAtQty: usd,
        lineCost: usd,
        warnings: z.array(z.string()),
      }),
    ),
    notFound: z.array(z.string()),
    cost,
  }),

  importPart: obj({
    project: z.string().optional(),
    engine: obj({ version: z.string(), path: z.string() }).optional().describe("The kicad-lcsc-manager engine that ran"),
    library: z.record(z.string(), z.unknown()).optional(),
    results: z.array(
      obj({
        lcsc: z.string(),
        success: z.boolean(),
        status: z.enum(["imported", "replaced", "already_present", "failed"]).optional(),
        error: z.string().optional(),
        warnings: z.array(z.string()).optional(),
        validation: z.string().optional().describe("Pin/pad number comparison of the imported symbol and footprint"),
      }),
    ),
    nextSteps: z.array(z.string()),
  }),
} as const;

/** `outputSchema` for registerTool, or nothing when structured output is off. */
export function out<K extends keyof typeof OUT>(key: K): { outputSchema?: (typeof OUT)[K] } {
  return structuredOutputEnabled() ? { outputSchema: OUT[key] } : {};
}
