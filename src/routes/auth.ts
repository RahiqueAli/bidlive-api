import { Router } from "express";
import bcrypt from "bcryptjs";
import { authenticate, signToken } from "../lib/session.js";
import { route } from "../lib/http.js";
import { db, pool } from "../lib/db.js";
import { usersTable } from "../schema/users.js";
import { eq } from "drizzle-orm";
import { z } from "zod";

const router = Router();

const registerSchema = z.object({
  name: z.string().trim().min(1).max(80),
  email: z.string().email(),
  password: z.string().min(6),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

router.post("/register", route(async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "Invalid request body" });
    return;
  }

  const { name, email, password } = parsed.data;

  const passwordHash = await bcrypt.hash(password, 10);

  const [user] = await db
    .insert(usersTable)
    .values({ name, email, passwordHash })
    .onConflictDoNothing({ target: usersTable.email })
    .returning({
      id: usersTable.id,
      name: usersTable.name,
      email: usersTable.email,
    });

  if (!user) {
    res.status(409).json({ message: "Email already in use" });
    return;
  }

  res.status(201).json({ token: signToken(user.id), user });
}));

router.post("/login", route(async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "Invalid request body" });
    return;
  }

  const { email, password } = parsed.data;

  const [user] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.email, email))
    .limit(1);

  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    res.status(401).json({ message: "Invalid email or password" });
    return;
  }

  res.json({
    token: signToken(user.id),
    user: { id: user.id, name: user.name, email: user.email },
  });
}));

router.get("/me", authenticate, route(async (_req, res) => {
  const { rows } = await pool.query(`
    SELECT id, name, email, created_at AS "createdAt",
      (SELECT count(*)::int FROM bids WHERE user_id=users.id) AS "totalBids",
      (SELECT count(*)::int FROM auctions WHERE leader_id=users.id AND end_time<=now()) AS "auctionsWon"
    FROM users WHERE id=$1`, [res.locals.user.id]).catch(error => {
      // Keep existing accounts usable during a rollout before the auction migration.
      if (error.code !== "42P01") throw error;
      return pool.query(`SELECT id, name, email, created_at AS "createdAt",
        0 AS "totalBids", 0 AS "auctionsWon" FROM users WHERE id=$1`, [res.locals.user.id]);
    });
  res.json(rows[0]);
}));

router.patch("/me", authenticate, route(async (req, res) => {
  const { name } = registerSchema.pick({ name: true }).parse(req.body);
  await pool.query("UPDATE users SET name=$1 WHERE id=$2", [name, res.locals.user.id]);
  res.json({ success: true });
}));

export default router;
