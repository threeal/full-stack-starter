import * as v from "valibot";

/**
 * The code the server closes a connection with when the client's version differs from its own,
 * telling the client its page is outdated.
 */
export const OUTDATED_CLOSE_CODE = 4000;

/**
 * How long either side waits without any message from the other before treating the connection as
 * dead and closing it, in milliseconds. The server pings every 20 seconds, so a live connection
 * never goes this long silent.
 */
export const HEARTBEAT_TIMEOUT = 45_000;

/** A message the client sends to the server. */
export type ClientMessage =
  | { type: "call"; id: number; method: string; params: unknown }
  | { type: "subscribe"; key: string }
  | { type: "unsubscribe"; key: string }
  | { type: "pong" };

/** A message the server sends to the client. */
export const ServerMessage = v.variant("type", [
  v.object({ type: v.literal("result"), id: v.number(), value: v.unknown() }),
  v.object({
    type: v.literal("error"),
    id: v.number(),
    code: v.string(),
    message: v.string(),
  }),
  v.object({ type: v.literal("sync"), key: v.string(), value: v.unknown() }),
  v.object({
    type: v.literal("sync_error"),
    key: v.string(),
    code: v.string(),
    message: v.string(),
  }),
  v.object({ type: v.literal("ping") }),
]);

/** A message the server sends to the client. */
export type ServerMessage = v.InferOutput<typeof ServerMessage>;
