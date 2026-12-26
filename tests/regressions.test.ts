/** Wrong quantities and wrong parts that once came out without any warning. */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { rankCandidates } from "../src/engine/index.js";
import { suggestForLine } from "../src/engine/suggest.js";
import { JlcClient } from "../src/jlc/client.js";
import { groupBom, parseBomCsv, parseValue } from "../src/kicad/index.js";
import { formatOhms, loadBomLinesFromFile } from "../src/tools/common.js";
import type { BomLine, Part } from "../src/types.js";
import worker from "../worker/src/index.js";

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "kicad");
const OPTS = { boardQty: 10, stockMultiple: 5, maxCandidates: 5 };

describe("BOM CSV reference ranges", () => {
  const refs = (cell: string) => parseBomCsv(`"Refs","Value"\n"${cell}","10k"\n`).map((c) => c.reference);

  it("expands the ranges kicad-cli writes by default", () => {
    expect(refs("R1-R4,R6")).toEqual(["R1", "R2", "R3", "R4", "R6"]);
    expect(groupBom(parseBomCsv('"Refs","Value"\n"R1-R4,R6","10k"\n'))[0].qtyPerBoard).toBe(5);
    expect(refs("R08-R11")).toEqual(["R08", "R09", "R10", "R11"]);
  });

  it("leaves anything that is not a range of one prefix alone", () => {
    for (const ref of ["J1-2", "R4-R1", "R1-C4", "R1-R99999999"]) expect(refs(ref)).toEqual([ref]);
  });
});

describe("milliohm resistors", () => {
  const ohms = (v: string) => {
    const p = parseValue(v, "resistor");
    return p.kind === "resistance" ? p.ohms : undefined;
  };

  it("reads m + unit as milli, and a bare m or M as mega", () => {
    for (const v of ["10m\u03a9", "10m\u2126", "10 m\u03a9", "10mOhm", "10mR"]) expect(ohms(v)).toBeCloseTo(0.01, 9);
    for (const v of ["10M", "10m", "10M\u03a9", "10MR"]) expect(ohms(v)).toBe(10e6);
    expect(ohms("10kR")).toBe(10e3);
    expect(ohms("10R")).toBe(10);
  });

  it("shows small values without rounding them away", () => {
    expect(formatOhms(0.005)).toBe("5mΩ");
    expect(formatOhms(0.1)).toBe("0.1Ω");
  });
});

// Fixture ground truth: kicad-cli 10.0.9 `sch export bom` on root.kicad_sch.
describe("reused hierarchical sheets", () => {
  it("counts every placement, and applies sheet DNP and in-BOM flags", async () => {
    const res = await loadBomLinesFromFile(path.join(FIXTURES, "reused-sheet", "root.kicad_sch"));
    if (!res.ok) throw new Error(res.message);
    expect(res.lines.map((l) => [l.references.join(","), l.value, l.dnp])).toEqual([
      ["R1", "10k", false],
      ["R2,R3,R4,R5", "1k", false],
      ["R6", "47k", true],
    ]);
    expect(res.warnings).toEqual(["followed 4 hierarchical sheet(s)"]);
  });
});

function cap(id: number, description: string, extra: Partial<Part> = {}): Part {
  return {
    lcsc: `C${id}`, lcscId: id, mfr: `M${id}`, description, package: "0603", stock: 1e6, tier: "basic",
    priceBreaks: [{ qFrom: 1, qTo: null, price: 0.01 }], unitPrice: 0.01, productUrl: "", ...extra,
  };
}
function capLine(value: string): BomLine {
  return {
    references: ["C1"], qtyPerBoard: 1, value, package: "0603", componentClass: "capacitor",
    parsed: parseValue(value, "capacitor"), dnp: false,
  };
}

describe("capacitor voltage and dielectric", () => {
  const ids = (value: string, parts: Part[]) =>
    rankCandidates(capLine(value), parts, OPTS).map((c) => c.part.lcsc);

  it("never offers a lower voltage rating than the line asks for", () => {
    const parts = [cap(1, "100nF 16V X7R 0603"), cap(2, "100nF 50V X7R 0603", { tier: "extended" }), cap(3, "100nF 1kV X7R")];
    expect(ids("100nF/50V", parts).sort()).toEqual(["C2", "C3"]);
    expect(ids("100nF", parts)).toHaveLength(3);
  });

  it("keeps C0G lines on C0G parts, under any of its names", () => {
    expect(ids("1nF C0G", [cap(1, "1nF 50V X7R"), cap(2, "1nF 50V NP0")])).toEqual(["C2"]);
  });

  it("asks for review when the rating is not in the part data", async () => {
    const searcher = {
      searchCapacitors: async () => [cap(1, "100nF 0603")],
      searchComponents: async () => [], searchResistors: async () => [], getPart: async () => null,
    };
    const res = await suggestForLine(capLine("100nF/50V"), searcher, OPTS);
    expect(res.status).toBe("needs_review");
    expect(res.chosen?.warnings.join()).toContain("voltage rating unverified");
  });
});

it("a minimum stock does not hide parts whose stock is unreported", async () => {
  const rows = [
    { lcsc: 5, mfr: "a", package: "0603", stock: null, is_basic: true, price: 1 },
    { lcsc: 6, mfr: "b", package: "0603", stock: 10, is_basic: true, price: 1 },
  ];
  const client = new JlcClient({ fetchFn: async () => new Response(JSON.stringify({ components: rows })) });
  const parts = await client.searchComponents({ q: "a", minStock: 100 });
  expect(parts.map((p) => [p.lcsc, p.stockUnknown])).toEqual([["C5", true]]);
});

describe("hosted worker /part", () => {
  afterEach(() => vi.unstubAllGlobals());

  const live = async (row: Record<string, unknown>): Promise<Part> => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ components: [{ lcsc: 25804, ...row }] })));
    const res = await worker.fetch(new Request("https://w/part/C25804"), {} as never, {} as never);
    return (await res.json()) as Part;
  };

  it("reads both price formats of the live API", async () => {
    const want = [{ qFrom: 1, qTo: 999, price: 0.0014 }, { qFrom: 1000, qTo: null, price: 0.0011 }];
    expect((await live({ stock: 5, price: "1-999:0.0014,1000-:0.0011" })).priceBreaks).toEqual(want);
    expect((await live({ stock: 5, price: JSON.stringify(want) })).priceBreaks).toEqual(want);
  });

  it("marks unreported stock as unknown instead of zero", async () => {
    expect((await live({ stock: null })).stockUnknown).toBe(true);
    expect(await live({ stock: 0 })).not.toHaveProperty("stockUnknown");
  });
});
