export const privateHeaders = { "Cache-Control": "private, no-store" };
export function failure(error: string, status = 400) {
  return Response.json({ error }, { status, headers: privateHeaders });
}
export function sameSite(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  if (process.env.NEXTAUTH_URL) return origin === new URL(process.env.NEXTAUTH_URL).origin;
  // Next can internally use localhost even on a different public hostname.
  const protocol =
    request.headers.get("x-forwarded-proto") || new URL(request.url).protocol.slice(0, -1);
  return origin === protocol + "://" + request.headers.get("host");
}
export async function bounded(request: Request, max: number) {
  if (Number(request.headers.get("content-length")) > max || !request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}
