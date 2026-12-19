import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { checkRateLimit } from "@/lib/rate-limit";
import { sanitizePdfUploadFilename } from "@/lib/present/upload-validation";

export async function POST(request: NextRequest) {
  try {
    // Rate-limit: bound per-user request rate (added 2026-08-13).
    // PDF upload is bounded but not CPU-intensive — 10/min per user is generous.
    const rateLimitResponse = await checkRateLimit(request);
    if (rateLimitResponse) return rateLimitResponse;

    // Verify authentication — use the authenticated user's id, not client-supplied
    const ssr = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll() { return request.cookies.getAll(); },
          setAll() { /* no-op */ },
        },
      }
    );
    const { data: { user }, error: authError } = await ssr.auth.getUser();
    if (authError || !user?.id) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }
    const userId = user.id;

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!supabaseUrl || !serviceRoleKey) {
      return NextResponse.json({ error: "PDF import storage is not configured." }, { status: 503 });
    }

    // Service-role client for storage operations
    const supabase = createClient(supabaseUrl, serviceRoleKey);

    const formData = await request.formData();
    const rawFile = formData.get("file");

    if (!(rawFile instanceof File)) {
      return NextResponse.json({ error: "Missing file" }, { status: 400 });
    }
    const file = rawFile;

    if (!file.name.toLowerCase().endsWith(".pdf")) {
      return NextResponse.json({ error: "File must be a PDF" }, { status: 400 });
    }

    if (file.size > 50 * 1024 * 1024) {
      return NextResponse.json({ error: "PDF must be under 50MB" }, { status: 400 });
    }

    // Store the PDF and return metadata for client-side rendering
    // Client uses PDF.js to render pages as images
    const safeFilename = sanitizePdfUploadFilename(file.name);
    const pdfPath = `${userId}/pdf-imports/${Date.now()}-${safeFilename}`;
    
    const { error: uploadError } = await supabase.storage
      .from("quiz-images")
      .upload(pdfPath, file, { contentType: "application/pdf" });

    if (uploadError) {
      console.error("PDF upload error:", uploadError);
      return NextResponse.json({ error: "Failed to upload PDF" }, { status: 500 });
    }

    const { data } = supabase.storage.from("quiz-images").getPublicUrl(pdfPath);

    // Return PDF info for client-side page rendering
    // Client will use PDF.js to render pages as images
    return NextResponse.json({
      success: true,
      pdf: {
        url: data.publicUrl,
        filename: safeFilename,
      },
    });

  } catch (error) {
    console.error("PDF import error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to process PDF" },
      { status: 500 }
    );
  }
}
