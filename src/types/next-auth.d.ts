import { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface Session {
    /** Names this sign-in among the others of the account; not a secret. */
    signInId?: string;
    user: {
      id: string;
      role: "USER" | "MODERATOR" | "ADMIN";
    } & DefaultSession["user"];
  }

  interface User {
    role?: "USER" | "MODERATOR" | "ADMIN";
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    signInId?: string;
    /** When the person signed in, in milliseconds; stays the same while the cookie is renewed. */
    signedInAt?: number;
    role?: "USER" | "MODERATOR" | "ADMIN";
  }
}
