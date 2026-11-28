import { NextResponse } from "next/server";
import { signRequest } from "@worldcoin/idkit/signing";
import { route, bad } from "@/lib/http";

import { WORLD_ACTION } from "@/lib/world";

export const GET = route(async () => {
  const key = process.env.WORLD_RP_SIGNING_KEY, rp_id = process.env.WORLD_RP_ID;
  if (!key || !rp_id) return bad("World ID not configured", 503);
  const { sig, nonce, createdAt, expiresAt } = signRequest({ signingKeyHex: key, action: WORLD_ACTION, ttl: 300 });
  return NextResponse.json({ rp_id, nonce, created_at: createdAt, expires_at: expiresAt, signature: sig });
});
