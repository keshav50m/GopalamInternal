import { NextResponse } from "next/server";
import { clearSessionCookie } from "@/lib/manager-auth";

export async function POST() {
  return clearSessionCookie(NextResponse.json({ success: true }));
}
