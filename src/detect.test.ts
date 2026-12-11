import { describe, expect, it } from "vitest";
import { compatibility, matchProjects } from "./detect";
import { parseFlashLayout } from "./dfu/layout";
import { DESCRIPTORS } from "./fixtures";
import { findProject } from "./projects";
import { EXAMPLE_PROJECTS } from "./projects.example";

const f072 = parseFlashLayout(DESCRIPTORS.stm32f072);
const l432 = parseFlashLayout(DESCRIPTORS.stm32l432);
const f405 = parseFlashLayout(DESCRIPTORS.stm32f405);
const exampleA = findProject("example-a", EXAMPLE_PROJECTS);

describe("matchProjects", () => {
  it("maps each chip to its project", () => {
    expect(matchProjects(f072, EXAMPLE_PROJECTS).map((p) => p.id)).toEqual(["example-b"]);
    expect(matchProjects(l432, EXAMPLE_PROJECTS).map((p) => p.id)).toEqual(["example-a"]);
    expect(matchProjects(f405, EXAMPLE_PROJECTS)).toEqual([]);
  });
});

describe("compatibility", () => {
  it("matches the selected project", () => {
    expect(compatibility(exampleA, l432, EXAMPLE_PROJECTS).kind).toBe("match");
  });

  it("flags another known project's chip", () => {
    const c = compatibility(exampleA, f072, EXAMPLE_PROJECTS);
    expect(c.kind).toBe("mismatch");
    expect(c.kind === "mismatch" && c.detected.map((p) => p.id)).toEqual(["example-b"]);
  });

  it("suggests a project when none is selected", () => {
    expect(compatibility(undefined, l432, EXAMPLE_PROJECTS).kind).toBe("mismatch");
  });

  it("reports chips no project uses", () => {
    expect(compatibility(exampleA, f405, EXAMPLE_PROJECTS).kind).toBe("unknown");
  });
});
