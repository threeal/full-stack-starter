import type { Connect } from "./client.ts";
import { OUTDATED_CLOSE_CODE, type ServerMessage } from "./protocol.ts";

/** How long to wait before reconnecting, in milliseconds. */
export interface Backoff {
  /** The wait after the first failed attempt, doubled after each one. */
  initial: number;
  /** The longest wait. */
  max: number;
}

/** How to connect to the server's WebSocket. */
export interface WebSocketOptions {
  /** The version of the app that this page belongs to. */
  version: string;
  /** Called instead of reconnecting once the server runs another version. */
  onOutdated: () => void;
  /** How long to wait before reconnecting. */
  backoff?: Backoff;
}

/**
 * Connects to the server's WebSocket, carrying messages as JSON, and
 * reconnects whenever it closes.
 *
 * Each connection sends the page's version, and if the server runs another
 * one, it closes the connection with {@link OUTDATED_CLOSE_CODE}, after which
 * `onOutdated` is called and no reconnect follows.
 *
 * Each reconnect waits a random time between half and all of the current
 * wait, which doubles after each attempt up to `backoff.max`, and starts
 * over once a connection opens.
 * @param url - The URL of the server's WebSocket, without a query.
 * @param options - How to connect.
 * @returns A function that connects a client to the WebSocket.
 */
export function connectWebSocket(
  url: string,
  options: WebSocketOptions,
): Connect {
  const { onOutdated, backoff = { initial: 500, max: 10_000 } } = options;
  const query = new URLSearchParams({ version: options.version });
  return (receiver) => {
    let wait = backoff.initial;
    let webSocket: WebSocket;
    const connect = () => {
      webSocket = new WebSocket(`${url}?${query.toString()}`);
      webSocket.addEventListener("open", () => {
        wait = backoff.initial;
        receiver.open();
      });
      webSocket.addEventListener("message", (event: MessageEvent<string>) => {
        receiver.receive(JSON.parse(event.data) as ServerMessage);
      });
      webSocket.addEventListener("close", (event) => {
        receiver.close();
        if (event.code === OUTDATED_CLOSE_CODE) {
          onOutdated();
          return;
        }
        setTimeout(connect, wait * (0.5 + Math.random() / 2));
        wait = Math.min(wait * 2, backoff.max);
      });
    };
    connect();
    return {
      send: (message) => {
        webSocket.send(JSON.stringify(message));
      },
    };
  };
}
