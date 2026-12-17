import { strToU8, zipSync } from "fflate";

export interface ZipMarkdownEntry {
  name: string;
  markdown: string;
}

export function buildMarkdownZip(entries: readonly ZipMarkdownEntry[]): Uint8Array {
  const files: Record<string, Uint8Array> = {};
  for (const entry of entries) {
    files[entry.name] = strToU8(entry.markdown);
  }
  // Data URIs barely shrink. A low level keeps the export fast.
  return zipSync(files, { level: 1 });
}
