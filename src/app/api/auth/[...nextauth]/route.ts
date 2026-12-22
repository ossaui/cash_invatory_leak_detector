import NextAuth from "next-auth";
import { options, configured } from "@/lib/auth";
const handler = NextAuth(options);
async function auth(request: Request, ctx: { params: Promise<{ nextauth: string[] }> }) {
  if (!configured()) return new Response("Sign-in is not configured.", { status: 503 });
  return handler(request, ctx);
}
export { auth as GET, auth as POST };
