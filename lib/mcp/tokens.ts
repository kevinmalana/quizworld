import { createHash, randomBytes } from "node:crypto";

export const MCP_SCOPES = [
  "quizzes:read",
  "quizzes:write",
  "rooms:host",
  "reports:read:aggregate",
] as const;

export type McpScope = (typeof MCP_SCOPES)[number];

export const TOKEN_PREFIX = "qw_pat_";
const PAT_REGEX = /^qw_pat_[A-Za-z0-9_-]{32,128}$/;

export function generatePersonalAccessToken(): {
  token: string;
  prefix: string;
  hash: string;
} {
  const secret = randomBytes(32).toString("base64url");
  const token = `${TOKEN_PREFIX}${secret}`;
  return {
    token,
    prefix: token.slice(0, 14),
    hash: hashPersonalAccessToken(token),
  };
}

export function hashPersonalAccessToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function extractBearerPat(authorizationHeader: string | null): string | null {
  if (!authorizationHeader) return null;
  const match = authorizationHeader.match(/^Bearer\s+(\S+)$/i);
  if (!match) return null;
  const candidate = match[1].trim();
  return PAT_REGEX.test(candidate) ? candidate : null;
}

export function sanitizeScopes(input: unknown): McpScope[] {
  if (!Array.isArray(input)) return [...MCP_SCOPES];
  const allowed = new Set<string>(MCP_SCOPES);
  const filtered = [...new Set(input.filter((s): s is McpScope => typeof s === "string" && allowed.has(s)))];
  return filtered.length > 0 ? filtered : [...MCP_SCOPES];
}

export function hasMcpScope(granted: readonly string[], required: McpScope): boolean {
  return granted.includes(required);
}
