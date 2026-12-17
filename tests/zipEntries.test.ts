import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { strFromU8, unzipSync } from "fflate";
import { buildMarkdownZip } from "../src/managers/zipArchive.ts";
import { firstFreeZipName, planZipEntries, zipFileName } from "../src/managers/zipEntries.ts";

const now = new Date(2026, 10, 26, 9, 5);

describe("zip entries", () => {
  const notes = [
    { path: "Cliente/brief.md", basename: "brief" },
    { path: "Cliente/notas/reunion.md", basename: "reunion" },
    { path: "Cliente/notas/brief.md", basename: "brief" },
  ];

  it("keeps folders and original names relative to the chosen folder", () => {
    const entries = planZipEntries(notes, {
      rootFolder: "Cliente",
      layout: "tree",
      names: "original",
      pattern: "{{noteName}}",
      now,
    });
    assert.deepEqual(
      entries.map((entry) => entry.entryName),
      ["brief.md", "notas/brief.md", "notas/reunion.md"],
    );
  });

  it("flattens notes and suffixes names that collide", () => {
    const entries = planZipEntries(notes, {
      rootFolder: "Cliente",
      layout: "flat",
      names: "original",
      pattern: "{{noteName}}",
      now,
    });
    assert.deepEqual(
      entries.map((entry) => entry.entryName),
      ["brief.md", "brief-2.md", "reunion.md"],
    );
  });

  it("applies the file name pattern inside the kept folders", () => {
    const entries = planZipEntries(notes, {
      rootFolder: "Cliente",
      layout: "tree",
      names: "pattern",
      pattern: "{{noteName}}-{{date}}",
      now,
    });
    assert.deepEqual(
      entries.map((entry) => entry.entryName),
      ["brief-2026-11-26.md", "notas/brief-2026-11-26.md", "notas/reunion-2026-11-26.md"],
    );
  });

  it("suffixes a pattern that ignores the note name", () => {
    const entries = planZipEntries(
      [
        { path: "Carpeta/a.md", basename: "a" },
        { path: "Carpeta/b.md", basename: "b" },
      ],
      { rootFolder: "Carpeta", layout: "flat", names: "pattern", pattern: "export", now },
    );
    assert.deepEqual(
      entries.map((entry) => entry.entryName),
      ["export.md", "export-2.md"],
    );
  });

  it("names the zip after the folder and finds a free name", async () => {
    assert.equal(zipFileName("Cliente"), "Cliente.zip");
    assert.equal(zipFileName(""), "notas.zip");
    const taken = new Set(["notas.zip", "notas-2.zip"]);
    const free = await firstFreeZipName("notas.zip", async (candidate) => taken.has(candidate));
    assert.equal(free, "notas-3.zip");
  });
});

describe("markdown zip", () => {
  it("round-trips the markdown entries", () => {
    const bytes = buildMarkdownZip([
      { name: "brief.md", markdown: "# Brief" },
      { name: "notas/reunion.md", markdown: "Hola" },
    ]);
    const unzipped = unzipSync(bytes);
    assert.equal(strFromU8(unzipped["brief.md"] ?? new Uint8Array()), "# Brief");
    assert.equal(strFromU8(unzipped["notas/reunion.md"] ?? new Uint8Array()), "Hola");
  });
});
