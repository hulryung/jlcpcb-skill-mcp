/**
 * Behavior that matters across MCP clients: tool annotations, the doctrine
 * exposed as prompts/resources, output size, and path resolution when the
 * server does not run in the project directory.
 */
import { afterEach, describe, expect, it } from "vitest";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { ListRootsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { buildServer, type JlcClientLike } from "../../src/server.js";
import { GUIDE_URI, HEURISTICS_URI } from "../../src/guide.js";
import { renderMarkdown } from "../../src/cli/render.js";
import { splitToolText } from "../../src/cli/main.js";
import type { Part } from "../../src/types.js";

function part(id: number, over: Partial<Part> = {}): Part {
  return {
    lcsc: `C${id}`,
    lcscId: id,
    mfr: `MFR${id}`,
    description: "Thick Film Resistors 10kOhm ±1% 100mW 0603 ".repeat(6),
    package: "0603",
    stock: 1_000_000 - id,
    tier: "extended",
    priceBreaks: [{ qFrom: 1, qTo: null, price: 0.001 + id / 1e6 }],
    unitPrice: 0.001 + id / 1e6,
    attributes: { Resistance: "10kΩ", Tolerance: "±1%" },
    productUrl: `https://jlcpcb.com/partdetail/C${id}`,
    ...over,
  };
}

const resistors = [part(1, { tier: "basic" }), part(2), part(3), part(4), part(5)];

const stub: JlcClientLike = {
  searchComponents: async () => [],
  searchResistors: async () => resistors,
  searchCapacitors: async () => [],
  getPart: async () => null,
  getPassiveDetail: async () => null,
  listCategories: async () => [],
};

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (cleanups.length > 0) await cleanups.pop()!();
});

async function connect(roots?: string[]): Promise<Client> {
  const server = buildServer({ client: stub });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client(
    { name: "test", version: "0" },
    roots ? { capabilities: { roots: {} } } : undefined,
  );
  if (roots) {
    client.setRequestHandler(ListRootsRequestSchema, async () => ({
      roots: roots.map((r) => ({ uri: pathToFileURL(r).href, name: path.basename(r) })),
    }));
  }
  await Promise.all([server.connect(b), client.connect(a)]);
  cleanups.push(async () => {
    await client.close();
    await server.close();
  });
  return client;
}

async function tmp(): Promise<string> {
  const dir = realpathSync(await mkdtemp(path.join(tmpdir(), "jlc-clients-")));
  cleanups.push(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

const text = (res: unknown): string => (res as { content: Array<{ text: string }> }).content[0].text;

const SCH = `(kicad_sch (version 20231120) (generator "eeschema")
  (symbol (lib_id "Device:R") (at 0 0 0) (unit 1) (in_bom yes) (on_board yes) (dnp no)
    (property "Reference" "R1" (at 0 0 0))
    (property "Value" "10k" (at 0 0 0))
    (property "Footprint" "Resistor_SMD:R_0603_1608Metric" (at 0 0 0))
  )
)`;

describe("tool annotations", () => {
  it("marks lookups read-only so clients can auto-approve them, and the importer as a write", async () => {
    const { tools } = await (await connect()).listTools();
    const hint = (name: string) => tools.find((t) => t.name === name)?.annotations;
    for (const name of [
      "search_parts",
      "search_passives",
      "get_part",
      "find_alternatives",
      "analyze_kicad",
      "suggest_bom_parts",
      "estimate_assembly_cost",
    ]) {
      expect(hint(name)?.readOnlyHint, name).toBe(true);
    }
    expect(hint("analyze_kicad")?.openWorldHint).toBe(false);
    expect(hint("import_part_to_kicad")?.readOnlyHint).toBe(false);
  });
});

describe("selection guide for clients without skills", () => {
  it("serves the guide and the heuristics as resources", async () => {
    const client = await connect();
    const uris = (await client.listResources()).resources.map((r) => r.uri);
    expect(uris).toEqual(expect.arrayContaining([GUIDE_URI, HEURISTICS_URI]));
    const guide = await client.readResource({ uri: GUIDE_URI });
    const body = (guide.contents[0] as { text: string }).text;
    expect(body.startsWith("# JLCPCB Part Selection")).toBe(true); // frontmatter stripped
    expect(body).toContain("suggest_bom_parts");
  });

  it("offers a pick_parts prompt that embeds the guide and the arguments", async () => {
    const client = await connect();
    expect((await client.listPrompts()).prompts.map((p) => p.name).sort()).toEqual(["find_substitute", "pick_parts"]);
    const res = await client.getPrompt({ name: "pick_parts", arguments: { path: "/b/x.kicad_sch", board_qty: "50" } });
    const msg = (res.messages[0].content as { text: string }).text;
    expect(msg).toContain("`/b/x.kicad_sch`");
    expect(msg).toContain("Board quantity: 50");
    expect(msg).toContain("Selection heuristics");
  });

  it("pick_parts works with no arguments", async () => {
    const res = await (await connect()).getPrompt({ name: "pick_parts", arguments: {} });
    expect((res.messages[0].content as { text: string }).text).toContain("in this workspace");
  });

  it("find_substitute names the part", async () => {
    const res = await (await connect()).getPrompt({ name: "find_substitute", arguments: { lcsc: "C51118", reason: "extended fee" } });
    expect((res.messages[0].content as { text: string }).text).toContain("C51118 (extended fee)");
  });

  it("tells every client about absolute paths and unknown stock up front", async () => {
    const client = await connect();
    const instructions = client.getInstructions() ?? "";
    expect(instructions).toMatch(/ABSOLUTE paths/);
    expect(instructions).toMatch(/stock unknown/i);
    expect(instructions).toContain(GUIDE_URI);
  });
});

describe("suggest_bom_parts output size", () => {
  const args = { bom_lines: [{ value: "10k", package: "0603" }], board_qty: 10 };

  it("is compact by default: chosen part plus at most two trimmed alternatives", async () => {
    const { data } = splitToolText(text(await (await connect()).callTool({ name: "suggest_bom_parts", arguments: args })));
    const line = (data as any).lines[0];
    expect(line.chosen.lcsc).toBe("C1");
    expect(line.chosen.description.length).toBeLessThanOrEqual(80);
    expect(line.chosen.lineCost).toBeGreaterThan(0);
    expect(line.chosen.reasons).toBeUndefined();
    expect(line.candidates).toBeUndefined();
    expect(line.alternatives.map((a: any) => a.lcsc)).toEqual(["C2", "C3"]);
    expect(line.alternatives[0].description).toBeUndefined();
  });

  it("returns every candidate with detail: full, and that is much larger", async () => {
    const client = await connect();
    const compact = text(await client.callTool({ name: "suggest_bom_parts", arguments: args }));
    const full = text(await client.callTool({ name: "suggest_bom_parts", arguments: { ...args, detail: "full" } }));
    const line = (splitToolText(full).data as any).lines[0];
    expect(line.candidates).toHaveLength(5);
    expect(full.length).toBeGreaterThan(compact.length * 1.8);
  });
});

describe("paths when the server runs elsewhere", () => {
  it("resolves a relative path against the client's workspace roots", async () => {
    const dir = await tmp();
    await mkdir(path.join(dir, "hw"));
    await writeFile(path.join(dir, "hw", "board.kicad_sch"), SCH);
    const client = await connect(["/definitely/not/here", dir]);
    const res = await client.callTool({ name: "analyze_kicad", arguments: { path: "hw/board.kicad_sch" } });
    expect(res.isError ?? false).toBe(false);
    expect((splitToolText(text(res)).data as any).file).toBe(path.join(dir, "hw", "board.kicad_sch"));
  });

  it("accepts a project directory and finds its root schematic", async () => {
    const dir = await tmp();
    await writeFile(path.join(dir, "board.kicad_pro"), "{}");
    await writeFile(path.join(dir, "board.kicad_sch"), SCH);
    await writeFile(path.join(dir, "sub.kicad_sch"), SCH);
    const res = await (await connect()).callTool({ name: "suggest_bom_parts", arguments: { path: dir } });
    expect(res.isError ?? false).toBe(false);
    expect((splitToolText(text(res)).data as any).file).toBe(path.join(dir, "board.kicad_sch"));
  });

  it("says where it looked when a relative path is not found", async () => {
    const dir = await tmp();
    const res = await (await connect([dir])).callTool({ name: "analyze_kicad", arguments: { path: "nope.kicad_sch" } });
    expect(res.isError).toBe(true);
    expect(text(res)).toContain(path.join(dir, "nope.kicad_sch"));
    expect(text(res)).toMatch(/absolute path/);
  });

  it("import_part_to_kicad refuses a project directory that does not exist", async () => {
    const res = await (await connect()).callTool({
      name: "import_part_to_kicad",
      arguments: { lcsc: "C25804", project_dir: "/definitely/not/here/proj" },
    });
    expect(res.isError).toBe(true);
    expect(text(res)).toMatch(/KiCad project not found: \/definitely\/not\/here\/proj/);
  });
});

describe("CLI rendering", () => {
  it("renders a suggestion as a table with cost, notes and open lines", () => {
    const md = renderMarkdown("suggest_bom_parts", {
      boardQty: 20,
      lines: [
        {
          line: { references: ["R1", "R2"], qtyPerBoard: 2, value: "10k", package: "0603" },
          status: "matched",
          chosen: { lcsc: "C25804", mfr: "0603WAF1002T5E", tier: "basic", stock: 0, stockUnknown: true, unitPriceAtQty: 0.0012, lineCost: 0.048 },
          notes: [],
        },
        {
          line: { references: ["U1"], qtyPerBoard: 1, value: "ESP32|C3", package: "QFN-32" },
          status: "needs_review",
          chosen: { lcsc: "C2838500", mfr: "ESP32-C3", tier: "extended", stock: 4932, unitPriceAtQty: 1.58, lineCost: 31.6 },
          alternatives: [{ lcsc: "C2858491", mfr: "ESP32-C3FH4", tier: "extended", stock: 11853, unitPriceAtQty: 1.7 }],
          notes: ["ic matched via free-text search"],
        },
      ],
      cost: { componentCostTotal: 31.65, loadingFees: 3, extendedCount: 1, preferredCount: 0, basicCount: 1, total: 34.65, perBoard: 1.73 },
      notes: ["1 extended part chosen"],
    });
    expect(md).toContain("## Suggested BOM (20 boards)");
    expect(md).toContain("| R1 R2 | 2 | 10k | 0603 | C25804 | 0603WAF1002T5E | basic | unknown | $0.0012 | $0.048 | matched |");
    expect(md).toContain("ESP32\\|C3"); // pipes escaped inside table cells
    expect(md).toContain("- Total: $34.65 ($1.73/board");
    expect(md).toContain("### Lines to resolve");
    expect(md).toContain("  - C2858491 ESP32-C3FH4 (extended, stock 11,853, $1.70)");
  });

  it("splitToolText separates the summary from the JSON payload", () => {
    expect(splitToolText('2 parts found\n\n```json\n{"a":1}\n```')).toEqual({ summary: "2 parts found", data: { a: 1 } });
    expect(splitToolText("plain error")).toEqual({ summary: "plain error", data: undefined });
  });
});

describe("structured output (MCP outputSchema)", () => {
  it("declares an output schema on every tool", async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    expect(tools.length).toBe(8);
    for (const t of tools) expect(t.outputSchema, t.name).toMatchObject({ type: "object" });
  });

  it("returns the same data as structuredContent and in the text block", async () => {
    const client = await connect();
    // The SDK client validates structuredContent against the declared schema.
    const res = await client.callTool({
      name: "suggest_bom_parts",
      arguments: { bom_lines: [{ value: "10k", package: "0603", qty_per_board: 2 }], board_qty: 5 },
    });
    expect(res.isError).toBeFalsy();
    const text = (res.content as Array<{ text: string }>)[0].text;
    const { data } = splitToolText(text);
    expect(res.structuredContent).toEqual(data);
    expect((res.structuredContent as any).cost.boardQty).toBe(5);
  });

  it("validates search and passive results too", async () => {
    const client = await connect();
    for (const [name, args] of [
      ["search_parts", { query: "anything" }],
      ["search_passives", { kind: "resistor", value: "10k" }],
    ] as const) {
      const res = await client.callTool({ name, arguments: args });
      expect(res.isError, name).toBeFalsy();
      expect(res.structuredContent, name).toBeDefined();
    }
  });

  it("can be switched off for clients that would read the result twice", async () => {
    process.env.JLCPCB_STRUCTURED_OUTPUT = "0";
    cleanups.push(async () => {
      delete process.env.JLCPCB_STRUCTURED_OUTPUT;
    });
    const client = await connect();
    const { tools } = await client.listTools();
    expect(tools.every((t) => t.outputSchema === undefined)).toBe(true);
    const res = await client.callTool({ name: "search_parts", arguments: { query: "x" } });
    expect(res.structuredContent).toBeUndefined();
  });
});

describe("KiCad 10 design variants", () => {
  const fixture = path.resolve("tests/fixtures/kicad/kicad10-variant.kicad_sch");

  it("lists the variants and reads the base design by default", async () => {
    const client = await connect();
    const res = await client.callTool({ name: "analyze_kicad", arguments: { path: fixture } });
    const d = res.structuredContent as any;
    expect(d.variants).toEqual(["Lite"]);
    expect(d.variant).toBeUndefined();
    const r1 = d.lines.find((l: any) => l.references.includes("R1"));
    expect(r1.value).toBe("10k");
    expect(r1.references).toEqual(["R1", "R2"]);
  });

  it("applies a variant's DNP and field overrides, as KiCad's own BOM export does", async () => {
    const client = await connect();
    const res = await client.callTool({ name: "analyze_kicad", arguments: { path: fixture, variant: "lite" } });
    const d = res.structuredContent as any;
    expect(d.variant).toBe("Lite");
    const r1 = d.lines.find((l: any) => l.references.includes("R1"));
    expect(r1).toMatchObject({ references: ["R1"], value: "22k", dnp: true });
    expect(d.lines.find((l: any) => l.references.includes("R2"))).toMatchObject({ value: "10k", dnp: false });
  });

  it("names the available variants when asked for one that does not exist", async () => {
    const client = await connect();
    const res = await client.callTool({ name: "suggest_bom_parts", arguments: { path: fixture, variant: "Pro" } });
    expect(res.isError).toBe(true);
    expect((res.content as Array<{ text: string }>)[0].text).toContain("Available: Lite");
  });
});

describe("terminal rendering", () => {
  const md = [
    "## Suggested BOM (20 boards)",
    "",
    "| Refs | Qty | Value | Tier | Stock | Unit | Status |",
    "|---|---|---|---|---|---|---|",
    "| R1 R2 | 2 | 10k | basic | unknown | $0.0012 | matched |",
    "| U1 | 1 | ESP32-C3 | extended | 4,932 | $1.58 | needs_review |",
    "",
    "- **U1** needs `review`",
  ].join("\n");

  it("aligns tables in columns and right-aligns numbers", async () => {
    const { toTerminal } = await import("../../src/cli/render.js");
    const lines = toTerminal(md).split("\n");
    expect(lines[0]).toBe("Suggested BOM (20 boards)");
    expect(lines[2]).toMatch(/^Refs\s+Qty\s+Value\s+Tier\s+Stock\s+Unit\s+Status/);
    expect(lines[3]).toMatch(/^─+(\s+─+)+$/);
    expect(lines[4]).toBe("R1 R2    2  10k       basic     unknown  $0.0012  matched");
    expect(lines[5]).toBe("U1       1  ESP32-C3  extended    4,932    $1.58  needs_review");
    expect(lines[7]).toBe("• U1 needs review");
    expect(toTerminal(md)).not.toContain("\u001b[");
  });

  it("colours tiers and statuses only when asked", async () => {
    const { toTerminal } = await import("../../src/cli/render.js");
    const out = toTerminal(md, { color: true });
    expect(out).toContain("\u001b[32mbasic");
    expect(out).toContain("\u001b[33mneeds_review");
  });

  it("shrinks the widest column to fit a narrow window", async () => {
    const { toTerminal } = await import("../../src/cli/render.js");
    const wide = `| LCSC | Description |\n|---|---|\n| C1 | ${"long text ".repeat(20)} |`;
    for (const line of toTerminal(wide, { width: 60 }).split("\n")) expect(line.length).toBeLessThanOrEqual(60);
  });

  it("renders an import result as a table with warnings and next steps", () => {
    const out = renderMarkdown("import_part_to_kicad", {
      engine: { version: "0.12.0", path: "/x" },
      library: { base_path: "/board/libs/lcsc" },
      results: [
        { lcsc: "C1", success: true, status: "imported", symbol: "S", footprint: "F", model_3d: { step: "a", wrl: "b" }, validation: "Distinct numbers: 2 pins, 2 pads" },
        { lcsc: "C2", success: true, status: "already_present", existing: { symbol: true, footprint: true, model_3d: true } },
        { lcsc: "C3", success: false, status: "failed", error: "no data", warnings: ["Pins without pads: 3"] },
      ],
      nextSteps: ["Reopen the project in KiCad."],
    });
    expect(out).toContain("| C1 |  | imported | S | F | STEP + WRL | 2 pins, 2 pads |");
    expect(out).toContain("| C2 |  | already_present | kept | kept | kept |  |");
    expect(out).toContain("**C3** failed: no data");
    expect(out).toContain("**C3** Pins without pads: 3");
    expect(out).toContain("Engine: kicad-lcsc-manager 0.12.0");
    expect(out).toContain("- Reopen the project in KiCad.");
  });
});
