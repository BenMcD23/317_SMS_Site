import { NextRequest, NextResponse } from "next/server";

import { devBypassEnabled } from "@/auth.config";
import { demoApi } from "@/lib/demo-api";

const noStore = { "Cache-Control": "no-store" };

/** Whether this is a demo: `{ demo }`. Always false on a build that can't offer
 *  the fake sign-in, without troubling the API. */
export async function GET() {
  if (!devBypassEnabled()) return NextResponse.json({ demo: false }, { headers: noStore });
  try {
    const res = await demoApi("");
    // 404 is a definite no. Anything else that isn't an answer is "couldn't check".
    if (!res.ok && res.status !== 404) throw new Error(`GET /demo: ${res.status}`);
    const demo = res.ok && (await res.json()).enabled === true;
    return NextResponse.json({ demo }, { headers: noStore });
  } catch (e) {
    console.error("[demo] couldn't check:", e);
    return NextResponse.json({ error: "API unreachable" }, { status: 503, headers: noStore });
  }
}

/** The names to pick from, for the right passcode. */
export async function POST(req: NextRequest) {
  if (!devBypassEnabled()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = await req.json().catch(() => null);
  try {
    const res = await demoApi("/people", { passcode: String(body?.passcode ?? "") });
    return NextResponse.json(await res.json(), { status: res.status, headers: noStore });
  } catch (e) {
    console.error("[demo] couldn't list people:", e);
    return NextResponse.json({ error: "API unreachable" }, { status: 503, headers: noStore });
  }
}
