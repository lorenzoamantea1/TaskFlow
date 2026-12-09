/**
 * Table-driven coverage of the client-side attachment allow-list mirror
 * (IMPROVEMENT_PLAN 3.5): extension/MIME allow-list, the 10 MiB size cap and
 * the `formatFileSize` unit boundaries.
 */
import { describe, expect, it } from "vitest";
import {
  ALLOWED_EXTENSIONS,
  MAX_ATTACHMENT_BYTES,
  fileExtension,
  formatFileSize,
  validateAttachment,
} from "@/utils/files";

/**
 * Build a real `File` and pin its `size` so boundary cases (empty, exactly the
 * cap, one over) need not allocate megabytes of content. `validateAttachment`
 * only reads `name`, `type` and `size`.
 */
function makeFile(name: string, type: string, size: number): File {
  const file = new File(["placeholder"], name, { type });
  Object.defineProperty(file, "size", { value: size, configurable: true });
  return file;
}

/* ------------------------------ fileExtension ------------------------------ */

describe("fileExtension", () => {
  it.each<[string, string]>([
    ["report.pdf", "pdf"],
    ["PHOTO.PNG", "png"],
    ["Archive.Tar.GZ", "gz"],
    ["no-extension", ""],
    ["", ""],
  ])("fileExtension(%o) → %o", (name, expected) => {
    expect(fileExtension(name)).toBe(expected);
  });
});

/* ------------------------- extension / MIME allow-list --------------------- */

/** One internally-consistent (extension, MIME) pair per allowed extension. */
const ALLOWED_PAIRS: [string, string][] = [
  ["pdf", "application/pdf"],
  ["png", "image/png"],
  ["jpg", "image/jpeg"],
  ["jpeg", "image/jpeg"],
  ["gif", "image/gif"],
  ["webp", "image/webp"],
  ["txt", "text/plain"],
  ["md", "text/markdown"],
  ["csv", "text/csv"],
  ["json", "application/json"],
  ["zip", "application/zip"],
  [
    "docx",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ],
  [
    "xlsx",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ],
];

describe("validateAttachment allow-list", () => {
  it("pairs table covers every exported allowed extension", () => {
    const paired = new Set(ALLOWED_PAIRS.map(([ext]) => ext));
    for (const ext of ALLOWED_EXTENSIONS) {
      expect(paired.has(ext)).toBe(true);
    }
  });

  it.each(ALLOWED_PAIRS)("accepts .%s with %s", (ext, mime) => {
    expect(validateAttachment(makeFile(`file.${ext}`, mime, 2048))).toBeNull();
  });

  it.each<[string]>([
    ["exe"],
    ["sh"],
    ["html"],
    ["htm"],
    ["svg"],
    ["js"],
    ["php"],
    ["bat"],
    ["cmd"],
    ["msi"],
  ])("rejects disallowed .%s", (ext) => {
    const result = validateAttachment(makeFile(`evil.${ext}`, "", 2048));
    expect(result).toContain("not supported");
  });

  it("rejects a file with no extension", () => {
    expect(validateAttachment(makeFile("README", "", 2048))).toBe(
      "File is missing an extension.",
    );
  });

  it("rejects an allowed extension carrying a disallowed MIME type", () => {
    const result = validateAttachment(
      makeFile("payload.png", "application/x-msdownload", 2048),
    );
    expect(result).toContain("Unsupported file type");
    expect(result).toContain("application/x-msdownload");
  });

  it("tolerates an empty MIME type when the extension is allowed", () => {
    expect(validateAttachment(makeFile("notes.txt", "", 2048))).toBeNull();
  });
});

/* -------------------------------- size cap -------------------------------- */

describe("validateAttachment size cap", () => {
  it("accepts a file exactly at the cap", () => {
    expect(
      validateAttachment(
        makeFile("big.pdf", "application/pdf", MAX_ATTACHMENT_BYTES),
      ),
    ).toBeNull();
  });

  it("rejects a file one byte over the cap", () => {
    const result = validateAttachment(
      makeFile("big.pdf", "application/pdf", MAX_ATTACHMENT_BYTES + 1),
    );
    expect(result).toContain("too large");
    expect(result).toContain("Maximum size");
  });

  it("rejects an empty file", () => {
    expect(validateAttachment(makeFile("empty.txt", "text/plain", 0))).toBe(
      "File is empty.",
    );
  });

  it("reports the extension error before the size error", () => {
    const result = validateAttachment(
      makeFile("evil.exe", "", MAX_ATTACHMENT_BYTES + 1),
    );
    expect(result).toContain("not supported");
    expect(result).not.toContain("too large");
  });
});

/* ------------------------------ formatFileSize ----------------------------- */

describe("formatFileSize", () => {
  const CASES: [number | null | undefined, string][] = [
    [null, "—"],
    [undefined, "—"],
    [0, "0 B"],
    [1, "1 B"],
    [1023, "1023 B"],
    [1024, "1.0 KB"],
    [1536, "1.5 KB"],
    [999 * 1024, "999 KB"],
    [10 * 1024, "10 KB"],
    [1024 * 1024, "1.0 MB"],
    [MAX_ATTACHMENT_BYTES, "10 MB"],
    [1024 ** 3, "1.0 GB"],
    [1024 ** 4, "1024 GB"],
  ];

  it.each(CASES)("formatFileSize(%o) → %o", (bytes, expected) => {
    expect(formatFileSize(bytes)).toBe(expected);
  });

  it("caps at GB (never emits a TB unit)", () => {
    expect(formatFileSize(1024 ** 4)).toBe("1024 GB");
    expect(formatFileSize(1024 ** 5)).toContain("GB");
  });
});