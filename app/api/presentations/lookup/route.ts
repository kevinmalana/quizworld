import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { lookupPresentationRecord } from "@/lib/presentation/lookup";

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const normalized = code?.trim().toUpperCase();
  if (!normalized || normalized.length !== 6 || !/^[0-9A-F]{6}$/i.test(normalized)) {
    return NextResponse.json({ found: false });
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    return NextResponse.json({ error: "Service unavailable" }, { status: 503 });
  }

  try {
    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false },
    });
    return await lookupPresentationRecord(normalized, admin);
  } catch {
    return NextResponse.json({ error: "Service unavailable" }, { status: 503 });
  }
}
