import { NextResponse } from "next/server";

/** Wrap a route handler: thrown Responses pass through, other errors become JSON 500s. */
export function route<A extends unknown[]>(fn: (...a: A) => Promise<Response>) {
  return async (...a: A) => {
    try {
      return await fn(...a);
    } catch (e) {
      if (e instanceof Response) return e;
      console.error(e);
      return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
    }
  };
}
export const bad = (msg: string, status = 400) => NextResponse.json({ error: msg }, { status });
