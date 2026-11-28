import { NextResponse } from "next/server";
import { route, bad } from "@/lib/http";
import { setSession, verifyLogin } from "@/lib/session";

export const POST = route(async (req: Request) => {
  const { wallet, nonce, signature } = await req.json();
  if (!(await verifyLogin(wallet, nonce, signature))) return bad("bad signature", 401);
  await setSession(wallet);
  return NextResponse.json({ ok: true, wallet });
});
