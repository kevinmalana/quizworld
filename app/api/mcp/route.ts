import { NextRequest, NextResponse } from "next/server";
import { extractBearerPat } from "@/lib/mcp/tokens";
import { handleMcpRpcRequest, type JsonRpcRequest } from "@/lib/mcp/server";
import {
  authenticateMcpToken,
  checkMcpTokenRateLimit,
  createServiceAdminClient,
  createSupabaseMcpBackend,
} from "@/lib/mcp/supabase-backend";

const MAX_BODY_BYTES = 262_144; // 256 KiB

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store",
};

export async function GET() {
  return NextResponse.json(
    {
      error: "Use HTTP POST with JSON-RPC 2.0 and Authorization: Bearer qw_pat_...",
      docs: "https://www.quizworld.xyz/llms.txt",
    },
    { status: 405, headers: { ...NO_STORE_HEADERS, Allow: "POST" } },
  );
}

export async function POST(request: NextRequest) {
  // Strictly Bearer Personal Access Token auth — reject cookie auth to prevent CSRF.
  const rawToken = extractBearerPat(request.headers.get("authorization"));
  if (!rawToken) {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: {
          code: -32001,
          message: "Missing or invalid Bearer API token. Create a scoped token at https://www.quizworld.xyz/profile.",
        },
      },
      { status: 401, headers: NO_STORE_HEADERS },
    );
  }

  const admin = createServiceAdminClient();
  if (!admin) {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32000, message: "MCP server is not configured on this environment." },
      },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }

  const principal = await authenticateMcpToken(admin, rawToken);
  if (!principal) {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32001, message: "Invalid, expired, or revoked API token." },
      },
      { status: 401, headers: NO_STORE_HEADERS },
    );
  }

  const quota = await checkMcpTokenRateLimit(admin, principal.tokenId, 30);
  if (!quota.allowed) {
    const status = quota.unavailable ? 503 : 429;
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: {
          code: quota.unavailable ? -32000 : -32005,
          message: quota.unavailable
            ? "MCP rate-limit storage is unavailable."
            : "MCP token rate limit exceeded (30 requests/minute).",
        },
      },
      {
        status,
        headers: {
          ...NO_STORE_HEADERS,
          "Retry-After": String(quota.retryAfterSeconds),
        },
      },
    );
  }

  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > MAX_BODY_BYTES) {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32600, message: "Request body exceeds 256 KiB limit." },
      },
      { status: 413, headers: NO_STORE_HEADERS },
    );
  }

  let bodyText: string;
  try {
    bodyText = await request.text();
  } catch {
    return NextResponse.json(
      { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Could not read request body." } },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  if (new TextEncoder().encode(bodyText).byteLength > MAX_BODY_BYTES) {
    return NextResponse.json(
      { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Request body exceeds 256 KiB limit." } },
      { status: 413, headers: NO_STORE_HEADERS },
    );
  }

  let rpc: JsonRpcRequest;
  try {
    rpc = JSON.parse(bodyText) as JsonRpcRequest;
  } catch {
    return NextResponse.json(
      { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error: invalid JSON." } },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  try {
    const backend = createSupabaseMcpBackend(admin);
    const response = await handleMcpRpcRequest(rpc, principal, backend);
    return NextResponse.json(response, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: rpc.id ?? null,
        error: {
          code: -32603,
          message: err instanceof Error ? err.message : "Internal MCP server error.",
        },
      },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
