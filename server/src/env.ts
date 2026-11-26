import type { SessionUser } from "./auth/session";
import type { Db } from "./db";

export type AppEnv = {
  Bindings: Env;
  Variables: {
    db: Db;
    /** Set by the session() middleware when the request has a valid session cookie. */
    user: SessionUser | null;
  };
};
