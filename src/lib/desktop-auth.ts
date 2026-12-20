import { getUserRow, type UserRow } from "@/lib/auth-adapter";
import { resolveServerDb } from "@/lib/db-server";
import { readBearerToken, verifyDesktopToken } from "@/lib/desktop-token";

export type DesktopUserResult =
  | { ok: true; user: UserRow }
  | { ok: false; status: number; error: string; message?: string };

export async function requireDesktopUser(
  req: Request,
): Promise<DesktopUserResult> {
  const token = readBearerToken(req);
  const userId = token ? verifyDesktopToken(token) : null;
  if (!userId) {
    return { ok: false, status: 401, error: "login_required" };
  }
  const db = await resolveServerDb();
  if (!db) {
    return {
      ok: false,
      status: 503,
      error: "db_unavailable",
      message: "Database unavailable",
    };
  }
  const user = await getUserRow(db, userId);
  if (!user) {
    return { ok: false, status: 401, error: "login_required" };
  }
  if (user.status === "banned") {
    return {
      ok: false,
      status: 403,
      error: "banned",
      message: "Account banned",
    };
  }
  return { ok: true, user };
}
