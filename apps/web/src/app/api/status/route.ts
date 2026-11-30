import { NextResponse } from "next/server";
import { fetchInternalApi } from "@/lib/server-api";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const res = await fetchInternalApi("health/ready", {
      headers: { Accept: "application/json" },
    });
    const apiBody = await res.json().catch(() => null);
    return NextResponse.json(
      {
        web: "ok",
        api_reachable: res.ok,
        api_status: res.status,
        binding_configured: Boolean(process.env.API_URL),
        api: apiBody,
      },
      { status: res.ok ? 200 : 502 }
    );
  } catch (err) {
    console.error("[api/status] Failed to reach internal api service via binding:", err);
    return NextResponse.json(
      {
        web: "ok",
        api_reachable: false,
        binding_configured: Boolean(process.env.API_URL),
        error: "Unable to reach internal api service.",
      },
      { status: 502 }
    );
  }
}
