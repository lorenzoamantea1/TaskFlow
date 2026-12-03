/** Client-side mirror of the contract's attachment rules. */
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MiB

/** Allow-list from API_CONTRACT.md (`Attachments`). */
export const ALLOWED_EXTENSIONS = [
  "pdf",
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "txt",
  "md",
  "csv",
  "json",
  "zip",
  "docx",
  "xlsx",
] as const;

export const ALLOWED_MIME_TYPES = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "text/plain",
  "text/markdown",
  "text/csv",
  "application/json",
  "application/zip",
  "application/x-zip-compressed",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
] as const;

export function fileExtension(filename: string): string {
  const parts = filename.split(".");
  return parts.length > 1 ? parts[parts.length - 1].toLowerCase() : "";
}

/** Returns an error message, or `null` when the file is acceptable. */
export function validateAttachment(file: File): string | null {
  const extension = fileExtension(file.name);
  if (!extension) return "File is missing an extension.";
  if (!(ALLOWED_EXTENSIONS as readonly string[]).includes(extension)) {
    return `“${extension}” files are not supported. Allowed: ${ALLOWED_EXTENSIONS.join(", ")}.`;
  }
  if (file.type && !(ALLOWED_MIME_TYPES as readonly string[]).includes(file.type)) {
    return `Unsupported file type (${file.type}).`;
  }
  if (file.size > MAX_ATTACHMENT_BYTES) {
    return `File is too large (${formatFileSize(file.size)}). Maximum size is ${formatFileSize(MAX_ATTACHMENT_BYTES)}.`;
  }
  if (file.size === 0) return "File is empty.";
  return null;
}

export function formatFileSize(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined) return "—";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unitIndex]}`;
}
