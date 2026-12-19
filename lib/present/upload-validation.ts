const ALLOWED_DECK_TYPES: Record<string, readonly string[]> = {
  ".pdf": ["application/pdf"],
  ".pptx": ["application/vnd.openxmlformats-officedocument.presentationml.presentation"],
  ".ppt": ["application/vnd.ms-powerpoint"],
};

/**
 * Normalizes a user-supplied PDF filename to a single safe path segment so
 * storage keys cannot traverse outside the authenticated user's prefix.
 */
export function sanitizePdfUploadFilename(rawName: string): string {
  const leaf = rawName.split(/[\\/]/).pop() ?? "";
  const withoutExt = leaf.toLowerCase().endsWith(".pdf") ? leaf.slice(0, -4) : leaf;
  const cleaned = withoutExt
    .replace(/\.{2,}/g, ".")
    .replace(/[^\w.-]/g, "_")
    .replace(/^[._-]+|[._-]+$/g, "");
  const safeBase = (cleaned || "import").slice(0, 80);
  return `${safeBase}.pdf`;
}

/**
 * Validates that a non-empty declared Content-Type matches the allowed MIME
 * types for the file's extension. Empty browser-omitted MIME types are allowed
 * to fall back to extension validation.
 */
export function isAllowedDeckMimeForExtension(ext: string, mimeType: string): boolean {
  const allowed = ALLOWED_DECK_TYPES[ext.toLowerCase()];
  if (!allowed) return false;
  const normalizedMime = mimeType.trim().toLowerCase();
  if (!normalizedMime) return true;
  return allowed.includes(normalizedMime);
}
