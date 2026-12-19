import { NextRequest, NextResponse } from "next/server";
import { extractBearerPat } from "@/lib/mcp/tokens";
import { handleMcpRpcRequest, type JsonRpcRequest } from "@/lib/mcp/server";
import {
  authenticateMcpToken,
  checkMcpTokenRateLimit,
  createServiceAdminClient,
  createSupabaseMcpBackend,
} from "@/lib/mcp/supabase-backend";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 262_144; // 256 KiB

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store",
};

async function readBoundedBodyText(
  request: NextRequest,
  maxBytes: number,
): Promise<{ ok: true; text: string } | { ok: false; tooLarge: boolean }> {
  const body = request.body;
  if (!body) {
    try {
      const text = await request.text();
      if (new TextEncoder().encode(text).byteLength > maxBytes) {
        return { ok: false, tooLarge: true };
      }
      return { ok: true, text };
    } catch {
      return { ok: false, tooLarge: false };
    }
  }

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return { ok: false, tooLarge: true };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, tooLarge: false };
  }

  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, text: new TextDecoder().decode(combined) };
}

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
  // Reject oversized Content-Length before touching Supabase.
  const contentLength = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32600, message: "Request body exceeds 256 KiB limit." },
      },
      { status: 413, headers: NO_STORE_HEADERS },
    );
  }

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

  const bodyResult = await readBoundedBodyText(request, MAX_BODY_BYTES);
  if (!bodyResult.ok) {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: bodyResult.tooLarge
          ? { code: -32600, message: "Request body exceeds 256 KiB limit." }
          : { code: -32700, message: "Could not read request body." },
      },
      { status: bodyResult.tooLarge ? 413 : 400, headers: NO_STORE_HEADERS },
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(bodyResult.text);
  } catch {
    return NextResponse.json(
      { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error: invalid JSON." } },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return NextResponse.json(
      { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid JSON-RPC 2.0 request object." } },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const rpc = parsed as JsonRpcRequest;
  const safeId =
    typeof rpc.id === "string" || typeof rpc.id === "number" ? rpc.id : null;

  // Per MCP 2025-03-26 Streamable HTTP transport: JSON-RPC notifications (no id) return 202 Accepted.
  if (
    rpc.jsonrpc === "2.0" &&
    typeof rpc.method === "string" &&
    rpc.method.startsWith("notifications/") &&
    rpc.id === undefined
  ) {
    return new NextResponse(null, { status: 202, headers: NO_STORE_HEADERS });
  }

  try {
    const backend = createSupabaseMcpBackend(admin);
    const response = await handleMcpRpcRequest(rpc, principal, backend);
    return NextResponse.json(response, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error("[MCP] Unhandled RPC error:", err);
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: safeId,
        error: {
          code: -32603,
          message: "Internal MCP server error.",
        },
      },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
