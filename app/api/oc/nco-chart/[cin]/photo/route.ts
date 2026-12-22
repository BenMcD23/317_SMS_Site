import type { NextRequest } from "next/server";
import { proxyToApiRaw } from "@/lib/api-proxy";

// An <img> can't send the bearer token, so the chart's photos come through here.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ cin: string }> }) {
  const { cin } = await params;
  return proxyToApiRaw(`/oc/nco-chart/${cin}/photo`);
}
