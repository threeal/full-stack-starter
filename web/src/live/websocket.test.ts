import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { HEARTBEAT_TIMEOUT, OUTDATED_CLOSE_CODE } from "./protocol.ts";
import { connectWebSocket, type Backoff } from "./websocket.ts";

class FakeWebSocket extends EventTarget {
  static last: FakeWebSocket;
  readonly url: string;
  readonly sent: unknown[] = [];

  constructor(url: string) {
    super();
    this.url = url;
    FakeWebSocket.last = this;
  }

  send(data: string): void {
    this.sent.push(JSON.parse(data));
  }

  open(): void {
    this.dispatchEvent(new Event("open"));
  }

  close(code = 1006): void {
    this.dispatchEvent(new CloseEvent("close", { code }));
  }

  receive(message: unknown): void {
    this.dispatchEvent(
      new MessageEvent("message", { data: JSON.stringify(message) }),
    );
  }
}

/**
 * Creates a receiver that records what the connection tells it.
 * @returns The receiver, made of mock functions.
 */
function fakeReceiver() {
  return { receive: vi.fn(), open: vi.fn(), close: vi.fn() };
}

/**
 * Connects to `/api/ws` as a page at version 1.0.0.
 * @param receiver - The receiver to connect.
 * @param backoff - How long to wait before reconnecting, if not the default.
 * @returns The transport, along with the mock called once outdated.
 */
function connect(receiver = fakeReceiver(), backoff?: Backoff) {
  const onOutdated = vi.fn();
  const transport = connectWebSocket("/api/ws", {
    version: "1.0.0",
    onOutdated,
    backoff,
  })(receiver);
  return { transport, onOutdated };
}

/**
 * Closes the current WebSocket and expects a new one exactly `wait`
 * milliseconds later.
 * @param wait - The expected wait before reconnecting.
 */
function expectReconnectAfter(wait: number): void {
  const closed = FakeWebSocket.last;
  closed.close();
  vi.advanceTimersByTime(wait - 1);
  expect(FakeWebSocket.last).toBe(closed);
  vi.advanceTimersByTime(1);
  expect(FakeWebSocket.last).not.toBe(closed);
}

beforeEach(() => {
  vi.stubGlobal("WebSocket", FakeWebSocket);
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("connectWebSocket", () => {
  test("sends messages as JSON", () => {
    const { transport } = connect();
    const webSocket = FakeWebSocket.last;
    expect(webSocket.url).toBe("/api/ws?version=1.0.0");
    transport.send({ type: "subscribe", key: "a" });
    expect(webSocket.sent).toEqual([{ type: "subscribe", key: "a" }]);
  });

  test("delivers messages parsed from JSON", () => {
    const receiver = fakeReceiver();
    connect(receiver);
    const message = { type: "sync", key: "a", version: 0, value: 1 };
    FakeWebSocket.last.receive(message);
    expect(receiver.receive).toHaveBeenCalledWith(message);
  });

  test("tells when the connection opens and closes", () => {
    const receiver = fakeReceiver();
    connect(receiver);
    FakeWebSocket.last.open();
    expect(receiver.open).toHaveBeenCalledOnce();
    FakeWebSocket.last.close();
    expect(receiver.close).toHaveBeenCalledOnce();
  });

  test("reconnects with a doubling wait that resets once open", () => {
    vi.spyOn(Math, "random").mockReturnValue(1);
    connect(fakeReceiver(), { initial: 100, max: 300 });
    expectReconnectAfter(100);
    expectReconnectAfter(200);
    expectReconnectAfter(300);
    expectReconnectAfter(300);
    FakeWebSocket.last.open();
    expectReconnectAfter(100);
  });

  test("waits at least half of the wait before reconnecting", () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    connect(fakeReceiver(), { initial: 100, max: 300 });
    expectReconnectAfter(50);
  });

  test("replies to pings without delivering them", () => {
    const receiver = fakeReceiver();
    connect(receiver);
    const webSocket = FakeWebSocket.last;
    webSocket.open();
    webSocket.receive({ type: "ping" });
    expect(webSocket.sent).toEqual([{ type: "pong" }]);
    expect(receiver.receive).not.toHaveBeenCalled();
  });

  test("closes and reconnects after hearing nothing for too long", () => {
    vi.spyOn(Math, "random").mockReturnValue(1);
    const receiver = fakeReceiver();
    connect(receiver, { initial: 100, max: 300 });
    const webSocket = FakeWebSocket.last;
    webSocket.open();
    vi.advanceTimersByTime(HEARTBEAT_TIMEOUT - 1);
    expect(receiver.close).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(receiver.close).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(100);
    expect(FakeWebSocket.last).not.toBe(webSocket);
  });

  test("waits from the last message before closing", () => {
    const receiver = fakeReceiver();
    connect(receiver);
    FakeWebSocket.last.open();
    vi.advanceTimersByTime(30_000);
    FakeWebSocket.last.receive({ type: "ping" });
    vi.advanceTimersByTime(HEARTBEAT_TIMEOUT - 1);
    expect(receiver.close).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(receiver.close).toHaveBeenCalledOnce();
  });

  test("stops reconnecting once outdated", () => {
    const receiver = fakeReceiver();
    const { onOutdated } = connect(receiver);
    const webSocket = FakeWebSocket.last;
    webSocket.close(OUTDATED_CLOSE_CODE);
    expect(receiver.close).toHaveBeenCalledOnce();
    expect(onOutdated).toHaveBeenCalledOnce();
    vi.runAllTimers();
    expect(FakeWebSocket.last).toBe(webSocket);
  });
});
