import { applySpeechRules } from "@/lib/speech-rules";

describe("applySpeechRules", () => {
  it("reads a paper size with inches and an ISO alternative", () => {
    expect(applySpeechRules(`(8.5" x 11" / A4)`)).toBe("(8 and a half by 11 inches or A 4)");
  });

  it("turns a mid-sentence bracket into a pause either side", () => {
    expect(applySpeechRules(`Keep printer paper (8.5" x 11" / A4) nearby.`)).toBe(
      "Keep printer paper — 8 and a half by 11 inches or A 4 — nearby.",
    );
    expect(applySpeechRules("Use copy paper (A4).")).toBe("Use copy paper — A 4.");
    expect(applySpeechRules("Its weight (on the ream), is light.")).toBe("Its weight — on the ream, is light.");
  });

  it("keeps a list in brackets together and tidies the end of a heading or abbreviation", () => {
    expect(applySpeechRules("roles (Developer, QA) handle it")).toBe("roles — Developer, QA — handle it");
    expect(applySpeechRules("### Task (BoardTask)")).toBe("### Task — BoardTask");
    expect(applySpeechRules("agents (Developer, QA, etc.) work")).toBe("agents — Developer, QA, etc. — work");
    expect(applySpeechRules("types (`AgentSlug`, etc.).")).toBe("types — `AgentSlug`, etc.");
    expect(applySpeechRules("Wait...")).toBe("Wait...");
  });

  it("leaves links, calls and brackets after a sentence end alone", () => {
    expect(applySpeechRules("see [the docs](https://x.y/z)")).toBe("see [the docs](https://x.y/z)");
    expect(applySpeechRules("call `fn(x)` first")).toBe("call `fn(x)` first");
    expect(applySpeechRules("Done. (See below.)")).toBe("Done. (See below.)");
    expect(applySpeechRules("(Optional) fold it")).toBe("(Optional) fold it");
  });

  it("reads inch dimensions with common fractions", () => {
    expect(applySpeechRules(`8.5" x 11"`)).toBe("8 and a half by 11 inches");
    expect(applySpeechRules(`11.75" × 8.25"`)).toBe("11 and three quarters by 8 and a quarter inches");
    expect(applySpeechRules(`8.5"x11"`)).toBe("8 and a half by 11 inches");
  });

  it("leaves other decimals for the voice to read", () => {
    expect(applySpeechRules(`8.3" x 11.7"`)).toBe("8.3 by 11.7 inches");
  });

  it("does not treat quoted strings as inches", () => {
    expect(applySpeechRules(`".NET 10" or ".NET 9"`)).toBe(`".NET 10" or ".NET 9"`);
  });

  it("reads paper weights", () => {
    expect(applySpeechRules(`"20 lb" or "80 gsm"`)).toBe(`"20 pound" or "80 grams per square metre"`);
    expect(applySpeechRules("24lbs")).toBe("24 pound");
  });

  it("only rewrites spaced slashes", () => {
    expect(applySpeechRules("and/or src/lib")).toBe("and/or src/lib");
  });

  it("does not split longer identifiers that start with A or B", () => {
    expect(applySpeechRules("A40 B12 A4x")).toBe("A40 B12 A4x");
  });
});
