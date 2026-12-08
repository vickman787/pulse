/**
 * Pulse mini faucet: signature verification, dependency-free.
 *
 * tweetnacl is not installed in this repo, so verification uses Node's
 * built-in node:crypto Ed25519 support: the 32-byte claimant public key
 * becomes a JWK, and crypto.verify checks the 64-byte signature over the
 * exact claim message. Server-only (node:crypto).
 */
import crypto from "node:crypto";
import bs58 from "bs58";

/** Verify a base58 Ed25519 signature over a message for a base58 address. */
export function verifyClaimSignature(
  address: string,
  message: string,
  signatureBase58: string,
): boolean {
  try {
    const pubkeyBytes = bs58.decode(address);
    const signature = bs58.decode(signatureBase58);
    if (pubkeyBytes.length !== 32 || signature.length !== 64) return false;
    const key = crypto.createPublicKey({
      key: {
        kty: "OKP",
        crv: "Ed25519",
        x: Buffer.from(pubkeyBytes).toString("base64url"),
      },
      format: "jwk",
    });
    return crypto.verify(null, Buffer.from(message, "utf8"), key, signature);
  } catch {
    return false;
  }
}
