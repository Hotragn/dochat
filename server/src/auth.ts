import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import type { NextFunction, Request, Response } from "express";
import type { Config } from "./config.js";

export const COOKIE = "session";
const MAX_AGE_MS = 7 * 24 * 3600 * 1000;

export const hashPassword = (pw: string) => bcrypt.hash(pw, 10);
export const checkPassword = (pw: string, hash: string) => bcrypt.compare(pw, hash);

export function setSession(res: Response, cfg: Config, userId: number) {
  const token = jwt.sign({ sub: String(userId) }, cfg.jwtSecret, { expiresIn: "7d" });
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: "lax", secure: cfg.production, maxAge: MAX_AGE_MS, path: "/" });
}
export const clearSession = (res: Response, cfg: Config) =>
  res.clearCookie(COOKIE, { httpOnly: true, sameSite: "lax", secure: cfg.production, path: "/" });

declare module "express-serve-static-core" {
  interface Request {
    userId?: number;
  }
}

export const requireAuth = (cfg: Config) => (req: Request, res: Response, next: NextFunction) => {
  try {
    const token = req.cookies?.[COOKIE];
    const payload = jwt.verify(token, cfg.jwtSecret, { algorithms: ["HS256"] }) as jwt.JwtPayload;
    req.userId = Number(payload.sub);
    if (!Number.isInteger(req.userId)) throw new Error("bad sub");
    next();
  } catch {
    res.status(401).json({ error: "Not signed in." });
  }
};
