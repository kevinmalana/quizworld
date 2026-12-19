import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { createServiceAdminClient } from "@/lib/mcp/supabase-backend";
import { generatePersonalAccessToken, sanitizeScopes } from "@/lib/mcp/tokens";

const MAX_ACTIVE_TOKENS = 10;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isSameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).origin === request.nextUrl.origin;
  } catch {
    return false;
  }
}

export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });

  const admin = createServiceAdminClient();
  if (!admin) return NextResponse.json({ error: "API tokens are not configured." }, { status: 503 });

  const { data, error } = await admin
    .from("api_tokens")
    .select("id, name, token_prefix, scopes, last_used_at, created_at, revoked_at")
    .eq("user_id", user.id)
    .is("revoked_at", null)
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: "Could not load API tokens." }, { status: 503 });
  }

  return NextResponse.json({ tokens: data ?? [] }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "Cross-origin token creation is forbidden." }, { status: 403 });
  }

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });

  const admin = createServiceAdminClient();
  if (!admin) return NextResponse.json({ error: "API tokens are not configured." }, { status: 503 });

  let body: { name?: string; scopes?: string[] };
  try {
    body = (await request.json()) as { name?: string; scopes?: string[] };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const name = typeof body.name === "string" ? body.name.trim().slice(0, 80) : "";
  if (!name) {
    return NextResponse.json({ error: "Enter a short name for this token (e.g. Claude Desktop)." }, { status: 400 });
  }

  const { count, error: countErr } = await admin
    .from("api_tokens")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id)
    .is("revoked_at", null);

  if (countErr) {
    return NextResponse.json({ error: "Could not check token limit." }, { status: 503 });
  }
  if ((count ?? 0) >= MAX_ACTIVE_TOKENS) {
    return NextResponse.json(
      { error: `You can have up to ${MAX_ACTIVE_TOKENS} active API tokens. Revoke an unused token first.` },
      { status: 400 },
    );
  }

  const scopes = sanitizeScopes(body.scopes);
  const { token, prefix, hash } = generatePersonalAccessToken();

  const { data: created, error: insertErr } = await admin
    .from("api_tokens")
    .insert({
      user_id: user.id,
      name,
      token_prefix: prefix,
      token_hash: hash,
      scopes,
    })
    .select("id, name, token_prefix, scopes, created_at")
    .single();

  if (insertErr || !created) {
    return NextResponse.json({ error: "Could not create API token." }, { status: 503 });
  }

  return NextResponse.json(
    { token, record: created },
    { status: 201, headers: { "Cache-Control": "no-store" } },
  );
}

export async function DELETE(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "Cross-origin token revocation is forbidden." }, { status: 403 });
  }

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });

  const id = request.nextUrl.searchParams.get("id") ?? "";
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "Invalid token ID." }, { status: 400 });
  }

  const admin = createServiceAdminClient();
  if (!admin) return NextResponse.json({ error: "API tokens are not configured." }, { status: 503 });

  const { error } = await admin
    .from("api_tokens")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_id", user.id)
    .is("revoked_at", null);

  if (error) {
    return NextResponse.json({ error: "Could not revoke API token." }, { status: 503 });
  }

  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
