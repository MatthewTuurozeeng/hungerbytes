import { Hono } from "hono";
import type { AppEnv } from "../env";
import { getHallmark } from "../hallmark/Hallmark";

/** Menu routes, for students and the counter (see index.ts). */
export const menu = new Hono<AppEnv>()
  /** Today's dishes with prices and portions left, and the wait for someone ordering now. */
  .get("/today", async (c) => c.json(await getHallmark(c.env).menuToday()));
