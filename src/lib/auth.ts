import { createHash } from "node:crypto";
import { getServerSession, type NextAuthOptions } from "next-auth";
import GoogleProvider from "next-auth/providers/google";
import { database } from "./db";
import { encrypt } from "./privacy";

declare module "next-auth" {
  interface Session {
    userId: string;
    role: "admin" | "client";
  }
}
export function configured() {
  return !!(
    process.env.NEXTAUTH_SECRET &&
    process.env.GOOGLE_CLIENT_ID &&
    process.env.GOOGLE_CLIENT_SECRET &&
    process.env.DATABASE_URL &&
    /^[a-f0-9]{64}$/i.test(process.env.PII_ENCRYPTION_KEY || "")
  );
}
export function identity(profile?: { email?: unknown; email_verified?: unknown; sub?: unknown }) {
  if (
    profile?.email_verified !== true ||
    typeof profile.email !== "string" ||
    typeof profile.sub !== "string" ||
    !profile.sub
  )
    return null;
  const email = profile.email.trim().toLowerCase();
  const userId = createHash("sha256")
    .update("google:" + profile.sub)
    .digest("hex");
  return { userId, email, admin: email === "ambar0gurav@gmail.com" };
}
export const options: NextAuthOptions = {
  secret: process.env.NEXTAUTH_SECRET,
  session: { strategy: "jwt", maxAge: 8 * 60 * 60 },
  providers: [
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID || "",
      clientSecret: process.env.GOOGLE_CLIENT_SECRET || "",
    }),
  ],
  logger: { error() {}, warn() {}, debug() {} },
  callbacks: {
    async signIn({ account, profile }) {
      const id = identity(profile);
      if (!configured() || account?.provider !== "google" || !id) return false;
      await database().query(
        `INSERT INTO folio.workspaces(user_id,email_ciphertext) VALUES($1,$2)
        ON CONFLICT(user_id) DO UPDATE SET email_ciphertext=excluded.email_ciphertext`,
        [id.userId, encrypt(id.email, "email:" + id.userId)],
      );
      return true;
    },
    async jwt({ profile, token }) {
      if (!profile) return token;
      const id = identity(profile);
      if (!id) throw Error("Unverified profile");
      return { sub: id.userId, admin: id.admin };
    },
    async session({ session, token }) {
      return {
        expires: session.expires,
        userId: token.sub!,
        role: token.admin === true ? "admin" : "client",
      };
    },
  },
};
export async function session() {
  if (!configured()) return null;
  const s = await getServerSession(options);
  return s?.userId && (s.role === "admin" || s.role === "client") ? s : null;
}
