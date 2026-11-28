import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { loginMessage } from "@/lib/session";

export async function GET(req: Request) {
  const wallet = new URL(req.url).searchParams.get("wallet") ?? "";
  const nonce = `${Date.now()}.${randomBytes(8).toString("hex")}`;
  return NextResponse.json({ nonce, message: loginMessage(wallet, nonce) });
}
