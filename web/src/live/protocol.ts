/**
 * The code the server closes a connection with when the client's version
 * differs from its own, telling the client its page is outdated.
 */
export const OUTDATED_CLOSE_CODE = 4000;

/**
 * How long either side waits without any message from the other before
 * treating the connection as dead and closing it, in milliseconds. The server
 * pings every 20 seconds, so a live connection never goes this long silent.
 */
export const HEARTBEAT_TIMEOUT = 45_000;

/** A message the client sends to the server. */
export type ClientMessage =
  | { type: "call"; id: number; method: string; params: unknown }
  | { type: "subscribe"; key: string }
  | { type: "unsubscribe"; key: string }
  | { type: "pong" };

/** A message the server sends to the client. */
export type ServerMessage =
  | { type: "result"; id: number; value: unknown }
  | { type: "error"; id: number; code: string; message: string }
  | { type: "sync"; key: string; version: number; value: unknown }
  | { type: "sync_error"; key: string; code: string; message: string }
  | { type: "ping" };
