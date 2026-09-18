import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code")?.trim().toUpperCase();
  if (!code || code.length !== 6 || !/^[0-9A-F]{6}$/i.test(code)) {
    return NextResponse.json({ found: false });
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    return NextResponse.json({ found: false });
  }

  try {
    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false },
    });
    const { data: pres, error } = await admin
      .from("presentations")
      .select("id, status, join_code")
      .eq("join_code", code)
      .maybeSingle();

    if (!error && pres?.join_code) {
      return NextResponse.json({
        found: true,
        code: pres.join_code,
        status: pres.status,
      });
    }
  } catch {
    // Ignore error and report not found
  }

  return NextResponse.json({ found: false });
}
