import { connect, createServer, type AddressInfo, type Socket } from 'node:net';

/** Eine Leitung zum Server, die sich wie ein Funkloch blockieren lässt. */
export interface DeadZone {
  url: string;
  /** Alles bleibt stecken, aber niemand meldet einen Fehler. */
  enter: () => void;
  /** Was stecken geblieben ist, ist verloren. Neue Verbindungen gehen wieder. */
  leave: () => void;
  /** Der Server kommt über WebSockets verspätet an, alles andere bleibt schnell. */
  delaySockets: (ms: number) => void;
  close: () => Promise<void>;
}

/** `target` wird für jede Verbindung neu gefragt, falls der Server umgezogen ist. */
export async function deadZone(target: () => string): Promise<DeadZone> {
  const sockets = new Set<Socket>();
  let blocked = false;
  let delayMs = 0;
  const server = createServer((phone) => {
    const { hostname, port } = new URL(target());
    const upstream = connect(Number(port), hostname);
    let lost = blocked;
    let webSocket = false;
    for (const [from, to] of [
      [phone, upstream],
      [upstream, phone],
    ]) {
      sockets.add(from);
      from.on('data', (data) => {
        lost ||= blocked;
        if (lost) return;
        webSocket ||= from === upstream && data.includes('101 Switching Protocols');
        if (webSocket && from === upstream && delayMs > 0) setTimeout(() => to.write(data), delayMs);
        else to.write(data);
      });
      from.on('error', () => {});
      from.on('close', () => {
        sockets.delete(from);
        if (!lost && !blocked) to.destroy();
      });
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    enter: () => {
      blocked = true;
    },
    leave: () => {
      blocked = false;
    },
    delaySockets: (ms) => {
      delayMs = ms;
    },
    close: () =>
      new Promise((resolve) => {
        for (const socket of sockets) socket.destroy();
        server.close(() => resolve());
      }),
  };
}
