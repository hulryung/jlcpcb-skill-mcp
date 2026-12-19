import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { VERSION } from "../src/version.js";

const json = (rel: string): any => JSON.parse(readFileSync(new URL(`../${rel}`, import.meta.url), "utf8"));

describe("version", () => {
  it("is the same in every manifest", () => {
    expect(json("package.json").version).toBe(VERSION);
    expect(json(".claude-plugin/plugin.json").version).toBe(VERSION);
    expect(json("gemini-extension.json").version).toBe(VERSION);
  });

  it("every manifest points at files that exist", () => {
    const pkg = json("package.json");
    for (const target of Object.values(pkg.bin as Record<string, string>)) {
      expect(() => readFileSync(new URL(`../${target}`, import.meta.url))).not.toThrow();
    }
    expect(json(".claude-plugin/plugin.json").skills).toBe("./skills/");
    expect(() => readFileSync(new URL("../skills/jlcpcb-parts/SKILL.md", import.meta.url))).not.toThrow();
  });
});
