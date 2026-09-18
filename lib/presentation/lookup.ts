import { NextResponse } from "next/server";

export type PresentationLookupDb = {
  from: (table: "presentations" | string) => {
    select: (fields: string) => {
      eq: (col1: string, val1: string) => {
        eq: (col2: string, val2: string) => {
          maybeSingle: () => Promise<{
            data: { join_code?: string } | null;
            error: { message?: string } | null;
          }>;
        };
      };
    };
  };
};

export async function lookupPresentationRecord(
  code: string | null | undefined,
  client: PresentationLookupDb
): Promise<NextResponse> {
  const normalized = code?.trim().toUpperCase();
  if (!normalized || normalized.length !== 6 || !/^[0-9A-F]{6}$/i.test(normalized)) {
    return NextResponse.json({ found: false });
  }

  try {
    const { data: pres, error } = await client
      .from("presentations")
      .select("join_code")
      .eq("join_code", normalized)
      .eq("status", "live")
      .maybeSingle();

    if (error) {
      return NextResponse.json({ error: "Service unavailable" }, { status: 503 });
    }

    if (pres?.join_code) {
      return NextResponse.json({
        found: true,
        code: pres.join_code,
      });
    }

    return NextResponse.json({ found: false });
  } catch {
    return NextResponse.json({ error: "Service unavailable" }, { status: 503 });
  }
}
