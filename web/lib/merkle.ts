import { createHash } from "node:crypto";

const sha = (...b: Buffer[]) => createHash("sha256").update(Buffer.concat(b)).digest();

/** Leaf = sha256(url | topic | note). Sorted-pair Merkle tree so proofs need no direction bits. */
export const leafHash = (url: string, topic: string, note = "") => sha(Buffer.from(`${url}|${topic}|${note}`));

export function merkleRoot(leaves: Buffer[]): Buffer {
  if (!leaves.length) return Buffer.alloc(32);
  let level = leaves;
  while (level.length > 1) {
    const next: Buffer[] = [];
    for (let i = 0; i < level.length; i += 2) {
      const a = level[i], b = level[i + 1] ?? level[i];
      next.push(Buffer.compare(a, b) <= 0 ? sha(a, b) : sha(b, a));
    }
    level = next;
  }
  return level[0];
}
