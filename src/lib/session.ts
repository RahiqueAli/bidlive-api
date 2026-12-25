import jwt from "jsonwebtoken";
import { z } from "zod";
import type { RequestHandler } from "express";
import { pool } from "./db.js";
import { ApiError } from "./http.js";

const secret = process.env.SESSION_SECRET;
if (!secret?.trim()) throw new Error("SESSION_SECRET must be set.");
const key = secret;
const claims = z.object({
  sub: z.union([z.number(), z.string().regex(/^[1-9]\d*$/)])
    .pipe(z.coerce.number().int().positive().max(2147483647)),
  exp: z.number(),
});

export function signToken(id: number) {
  return jwt.sign({ sub: id }, key, { expiresIn: "30d" });
}

export async function session(token: string) {
  let payload;
  try {
    payload = claims.parse(jwt.verify(token, key, { algorithms: ["HS256"] }));
  } catch {
    throw new ApiError(401, "Invalid or expired token");
  }
  const { rows } = await pool.query("SELECT id, name FROM users WHERE id=$1", [payload.sub]);
  if (!rows.length) throw new ApiError(401, "User not found");
  return { id: payload.sub, name: rows[0].name as string, expires: payload.exp };
}

export const authenticate: RequestHandler = (req, res, next) => {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) return next(new ApiError(401, "Not authenticated"));
  session(header.slice(7)).then(user => {
    res.locals.user = user;
    next();
  }).catch(next);
};
