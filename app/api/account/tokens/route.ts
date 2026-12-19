import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { createServiceAdminClient } from "@/lib/mcp/supabase-backend";
import { generatePersonalAccessToken, parseRequestedScopes } from "@/lib/mcp/tokens";

export const dynamic = "force-dynamic";

const MAX_ACTIVE_TOKENS = 10;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

function isSameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  if (origin) {
    try {
      return new URL(origin).origin === request.nextUrl.origin;
    } catch {
      return false;
    }
  }
  const referer = request.headers.get("referer");
  if (referer) {
    try {
      return new URL(referer).origin === request.nextUrl.origin;
    } catch {
      return false;
    }
  }
  return false;
}

export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401, headers: NO_STORE_HEADERS });

  const admin = createServiceAdminClient();
  if (!admin) return NextResponse.json({ error: "API tokens are not configured." }, { status: 503, headers: NO_STORE_HEADERS });

  const nowIso = new Date().toISOString();
  const { data, error } = await admin
    .from("api_tokens")
    .select("id, name, token_prefix, scopes, last_used_at, expires_at, created_at, revoked_at")
    .eq("user_id", user.id)
    .is("revoked_at", null)
    .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: "Could not load API tokens." }, { status: 503, headers: NO_STORE_HEADERS });
  }

  return NextResponse.json({ tokens: data ?? [] }, { headers: NO_STORE_HEADERS });
}

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "Cross-origin token creation is forbidden." }, { status: 403, headers: NO_STORE_HEADERS });
  }
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return NextResponse.json({ error: "Content-Type must be application/json." }, { status: 415, headers: NO_STORE_HEADERS });
  }

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401, headers: NO_STORE_HEADERS });

  const admin = createServiceAdminClient();
  if (!admin) return NextResponse.json({ error: "API tokens are not configured." }, { status: 503, headers: NO_STORE_HEADERS });

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400, headers: NO_STORE_HEADERS });
  }

  if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    return NextResponse.json({ error: "JSON object body is required." }, { status: 400, headers: NO_STORE_HEADERS });
  }

  const body = rawBody as { name?: unknown; scopes?: unknown };
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 80) : "";
  if (!name) {
    return NextResponse.json({ error: "Enter a short name for this token (e.g. Claude Desktop)." }, { status: 400, headers: NO_STORE_HEADERS });
  }

  const parsedScopes = parseRequestedScopes(body.scopes);
  if (!parsedScopes.ok) {
    return NextResponse.json({ error: parsedScopes.error }, { status: 400, headers: NO_STORE_HEADERS });
  }

  const { token, prefix, hash } = generatePersonalAccessToken();

  const { data: rpcResult, error: rpcErr } = await admin.rpc("create_api_token_atomic", {
    p_user_id: user.id,
    p_name: name,
    p_token_prefix: prefix,
    p_token_hash: hash,
    p_scopes: parsedScopes.scopes,
    p_max_active: MAX_ACTIVE_TOKENS,
    p_expires_at: null,
  });

  if (rpcErr || !rpcResult || typeof rpcResult !== "object") {
    return NextResponse.json({ error: "Could not create API token." }, { status: 503, headers: NO_STORE_HEADERS });
  }

  const result = rpcResult as { ok?: boolean; reason?: string; record?: Record<string, unknown> };
  if (!result.ok) {
    if (result.reason === "limit_reached") {
      return NextResponse.json(
        { error: `You can have up to ${MAX_ACTIVE_TOKENS} active API tokens. Revoke an unused token first.` },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }
    return NextResponse.json({ error: "Could not create API token." }, { status: 400, headers: NO_STORE_HEADERS });
  }

  return NextResponse.json(
    { token, record: result.record },
    { status: 201, headers: NO_STORE_HEADERS },
  );
}

export async function DELETE(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "Cross-origin token revocation is forbidden." }, { status: 403, headers: NO_STORE_HEADERS });
  }

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401, headers: NO_STORE_HEADERS });

  const id = request.nextUrl.searchParams.get("id") ?? "";
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "Invalid token ID." }, { status: 400, headers: NO_STORE_HEADERS });
  }

  const admin = createServiceAdminClient();
  if (!admin) return NextResponse.json({ error: "API tokens are not configured." }, { status: 503, headers: NO_STORE_HEADERS });

  const { error } = await admin
    .from("api_tokens")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_id", user.id)
    .is("revoked_at", null);

  if (error) {
    return NextResponse.json({ error: "Could not revoke API token." }, { status: 503, headers: NO_STORE_HEADERS });
  }

  return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
}
