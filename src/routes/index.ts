import market from "./market.js";
import { Router } from "express";
import healthRouter from "./health.js";
import authRouter from "./auth.js";

const router = Router();

router.use(healthRouter);
router.use("/auth", authRouter);

router.use(market);
export default router;
