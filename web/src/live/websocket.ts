import type { Connect } from "./client.ts";
import {
  HEARTBEAT_TIMEOUT,
  OUTDATED_CLOSE_CODE,
  type ClientMessage,
  type ServerMessage,
} from "./protocol.ts";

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
 * It replies to the server's pings right away, and closes the connection
 * itself once nothing has arrived for {@link HEARTBEAT_TIMEOUT}, judged by the
 * time since the last message rather than by when a timer fires, since
 * browsers throttle timers in background tabs.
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
      const socket = new WebSocket(`${url}?${query.toString()}`);
      webSocket = socket;
      let lastMessage = 0;
      let deadline: ReturnType<typeof setTimeout> | undefined;
      let ended = false;
      const end = (code?: number) => {
        if (ended) return;
        ended = true;
        clearTimeout(deadline);
        receiver.close();
        if (code === OUTDATED_CLOSE_CODE) {
          onOutdated();
          return;
        }
        setTimeout(connect, wait * (0.5 + Math.random() / 2));
        wait = Math.min(wait * 2, backoff.max);
      };
      const watch = () => {
        const silence = Date.now() - lastMessage;
        if (silence < HEARTBEAT_TIMEOUT) {
          deadline = setTimeout(watch, HEARTBEAT_TIMEOUT - silence);
          return;
        }
        socket.close();
        end();
      };
      socket.addEventListener("open", () => {
        wait = backoff.initial;
        lastMessage = Date.now();
        watch();
        receiver.open();
      });
      socket.addEventListener("message", (event: MessageEvent<string>) => {
        lastMessage = Date.now();
        const message = JSON.parse(event.data) as ServerMessage;
        if (message.type === "ping") {
          const pong: ClientMessage = { type: "pong" };
          socket.send(JSON.stringify(pong));
        } else {
          receiver.receive(message);
        }
      });
      socket.addEventListener("close", (event) => {
        end(event.code);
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
