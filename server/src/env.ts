import type { Role } from "@hungerbytes/core";

export type AppEnv = {
  Bindings: Env;
  Variables: {
    user?: { id: string; role: Role; displayName: string };
  };
};
