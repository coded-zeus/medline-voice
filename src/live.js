// Live view for browser calls: the web page listens here (Server-Sent Events) and shows captions,
// search results and the on-screen pharmacy phone. Each browser has its own random id, and only
// sees events from its own call.

const listeners = new Map(); // web id -> Set of open responses

export const isWebId = (id) => /^[a-z0-9]{8,32}$/.test(id ?? '');

// Browser callers show up as "client:web-<id>".
export const webIdFrom = (from) => {
  const id = String(from ?? '').match(/^client:web-([a-z0-9]{8,32})$/)?.[1];
  return id ?? null;
};

export function subscribe(id, res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write(': connected\n\n');
  if (!listeners.has(id)) listeners.set(id, new Set());
  listeners.get(id).add(res);
  // Keeps proxies from closing a quiet connection.
  const ping = setInterval(() => res.write(': ping\n\n'), 20_000);
  res.on('close', () => {
    clearInterval(ping);
    listeners.get(id)?.delete(res);
    if (listeners.get(id)?.size === 0) listeners.delete(id);
  });
}

export function emit(id, event) {
  if (!id) return;
  for (const res of listeners.get(id) ?? []) res.write(`data: ${JSON.stringify(event)}\n\n`);
}
