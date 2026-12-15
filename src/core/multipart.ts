import { MsgmcpError } from "../errors.js";
import type { MultipartBody } from "./operation.js";

// multipart/form-data encoder for the generated upload operations. The boundary is random and
// re-drawn when it occurs inside a part, so a part's bytes can never end the part early.
// Part names, file names and content types are restricted to header-safe ASCII.

const token = /^[!#-~]{1,128}$/; // visible ASCII without the double quote
const contentType = /^[A-Za-z0-9!#$&^_.+-]{1,64}\/[A-Za-z0-9!#$&^_.+-]{1,64}$/;
// A binary body's media type may carry parameters, e.g. text/csv; charset=utf-8.
const mediaType = /^[A-Za-z0-9!#$&^_.+-]{1,64}\/[A-Za-z0-9!#$&^_.+-]{1,64}(?:; ?[A-Za-z0-9_.-]{1,32}=[A-Za-z0-9_.-]{1,64}){0,4}$/;

export function encodeMultipart(body: unknown): { bytes: Uint8Array<ArrayBuffer>; contentType: string } {
  const parts = (body as MultipartBody | null)?.parts;
  if (!Array.isArray(parts) || parts.length === 0 || parts.length > 32) throw new MsgmcpError("validation");
  for (const part of parts as unknown[]) {
    const p = part as Record<string, unknown> | null;
    if (
      !p ||
      typeof p !== "object" ||
      typeof p.name !== "string" ||
      !token.test(p.name) ||
      typeof p.contentType !== "string" ||
      !contentType.test(p.contentType) ||
      !(p.data instanceof Uint8Array) ||
      (p.filename !== undefined && (typeof p.filename !== "string" || !token.test(p.filename)))
    )
      throw new MsgmcpError("validation");
  }
  const encoder = new TextEncoder();
  const typed = parts as MultipartBody["parts"];
  for (let attempt = 0; attempt < 8; attempt++) {
    const boundary = `msgmcp-${crypto.randomUUID()}`;
    const marker = encoder.encode(`--${boundary}`);
    if (typed.some((p) => contains(p.data, marker))) continue;
    const chunks: Uint8Array[] = [];
    for (const p of typed) {
      const filename = p.filename === undefined ? "" : `; filename="${p.filename}"`;
      chunks.push(
        encoder.encode(
          `--${boundary}\r\nContent-Disposition: form-data; name="${p.name}"${filename}\r\nContent-Type: ${p.contentType}\r\n\r\n`,
        ),
        p.data,
        encoder.encode("\r\n"),
      );
    }
    chunks.push(encoder.encode(`--${boundary}--\r\n`));
    const bytes = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
    let offset = 0;
    for (const c of chunks) {
      bytes.set(c, offset);
      offset += c.length;
    }
    return { bytes, contentType: `multipart/form-data; boundary=${boundary}` };
  }
  throw new MsgmcpError("validation");
}

// encodeBinary sends the one part of a binary upload (an image) as the raw body, with the part's
// own content type; its name and file name are not sent.
export function encodeBinary(body: unknown): { bytes: Uint8Array<ArrayBuffer>; contentType: string } {
  const parts = (body as MultipartBody | null)?.parts;
  if (!Array.isArray(parts) || parts.length !== 1) throw new MsgmcpError("validation");
  const part = parts[0] as Record<string, unknown> | null;
  if (!part || typeof part.contentType !== "string" || !mediaType.test(part.contentType) || !(part.data instanceof Uint8Array))
    throw new MsgmcpError("validation");
  return { bytes: new Uint8Array(part.data), contentType: part.contentType };
}

function contains(haystack: Uint8Array, needle: Uint8Array): boolean {
  outer: for (let i = 0; i + needle.length <= haystack.length; i++) {
    for (let j = 0; j < needle.length; j++) if (haystack[i + j] !== needle[j]) continue outer;
    return true;
  }
  return false;
}
