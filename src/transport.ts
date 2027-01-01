import { spawn, type ChildProcess } from "node:child_process";
import type { JsonRpcResponse, Transport } from "./types.ts";

/** Newline-delimited JSON-RPC over a spawned stdio MCP server. */
export class StdioTransport implements Transport {
  readonly label: string;
  private child: ChildProcess; private buf = ""; private nextId = 1;
  private pending = new Map<number, { resolve: (r: JsonRpcResponse) => void; reject: (e: Error) => void; timer: any }>();
  private rawWaiters: Array<(r: JsonRpcResponse | null) => void> = [];
  private notifications: string[] = [];
  stderr = "";
  private timeoutMs: number;
  private spawnError: Error | null = null;
  constructor(command: string, args: string[] = [], timeoutMs = 5000, env?: Record<string, string>) { this.timeoutMs = timeoutMs;
    this.label = [command, ...args].join(" ");
    this.child = spawn(command, args, { stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, ...env } });
    this.child.stdout!.setEncoding("utf8");
    this.child.stderr!.setEncoding("utf8");
    this.child.stderr!.on("data", (d: string) => { this.stderr += d; });
    this.child.stdout!.on("data", (d: string) => this.onData(d));
    // A mistyped server command emits an 'error' event; without a listener
    // Node rethrows it and the whole runner dies with a stack trace instead
    // of reporting a transport failure for the initialize check.
    this.child.on("error", (e) => {
      this.spawnError = new Error(`could not start server command "${this.label}": ${e.message}`);
      for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(this.spawnError); }
      this.pending.clear();
    });
    this.child.stdin!.on("error", () => {}); // EPIPE after exit; pending requests already rejected
    this.child.on("exit", (code) => {
      for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(new Error(`server exited (code ${code}) before responding`)); }
      this.pending.clear();
    });
  }
  private onData(d: string) {
    this.buf += d;
    let idx: number;
    while ((idx = this.buf.indexOf("\n")) >= 0) {
      const line = this.buf.slice(0, idx).trim(); this.buf = this.buf.slice(idx + 1);
      if (!line) continue;
      let msg: JsonRpcResponse;
      try { msg = JSON.parse(line); } catch {
        const w = this.rawWaiters.shift(); if (w) w(null); continue;
      }
      if (msg.method && msg.id === undefined) { this.notifications.push(msg.method); continue; }
      if (typeof msg.id === "number" && this.pending.has(msg.id)) {
        const p = this.pending.get(msg.id)!; this.pending.delete(msg.id); clearTimeout(p.timer); p.resolve(msg);
      } else { const w = this.rawWaiters.shift(); if (w) w(msg); }
    }
  }
  request(method: string, params: Record<string, unknown> = {}): Promise<JsonRpcResponse> {
    if (this.spawnError) return Promise.reject(this.spawnError);
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`timeout after ${this.timeoutMs}ms waiting for ${method}`)); }, this.timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.child.stdin!.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });
  }
  async notify(method: string, params: Record<string, unknown> = {}): Promise<void> {
    this.child.stdin!.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n");
  }
  raw(line: string): Promise<JsonRpcResponse | null> {
    return new Promise((resolve) => {
      const waiter = (r: JsonRpcResponse | null) => { clearTimeout(timer); resolve(r); };
      const timer = setTimeout(() => {
        // Drop the waiter on timeout: a stale waiter would swallow the
        // next unmatched message (for example the answer to a later raw
        // probe) and make that probe time out too.
        this.rawWaiters = this.rawWaiters.filter((w) => w !== waiter);
        resolve(null);
      }, this.timeoutMs);
      this.rawWaiters.push(waiter);
      this.child.stdin!.write(line + "\n");
    });
  }
  drainNotifications(): string[] { const out = this.notifications; this.notifications = []; return out; }
  async close(): Promise<void> { try { this.child.stdin!.end(); this.child.kill(); } catch {} }
}

/** Streamable-HTTP style transport: one JSON-RPC POST per message. */
export class HttpTransport implements Transport {
  readonly label: string; private nextId = 1; private url: string; private timeoutMs: number; private headers: Record<string, string>;
  private sessionId: string | null = null;
  private notifications: string[] = [];
  constructor(url: string, timeoutMs = 5000, headers: Record<string, string> = {}) { this.url = url; this.timeoutMs = timeoutMs; this.headers = headers; this.label = url; }
  private async post(body: string, expectId?: number): Promise<JsonRpcResponse | null> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
    try {
      // Streamable-HTTP servers assign a session at initialize via the
      // Mcp-Session-Id response header and reject later requests without
      // it. Capture it once and echo it on every following message.
      const res = await fetch(this.url, { method: "POST", signal: ctrl.signal,
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream",
          ...(this.sessionId ? { "mcp-session-id": this.sessionId } : {}), ...this.headers }, body });
      const assigned = res.headers.get("mcp-session-id");
      if (assigned) this.sessionId = assigned;
      const text = await res.text();
      if (!text.trim()) return null;
      // Accept plain JSON or SSE frames. A stream may carry notifications
      // (no id) before the actual response, so taking the first data line
      // would hand the runner a notification and fail every check against
      // an otherwise compliant server. Pick the frame answering this
      // request; for raw probes, the frame carrying an error.
      const frames = text.split("\n").filter((l) => l.startsWith("data:"))
        .map((l) => { try { return JSON.parse(l.slice(5).trim()); } catch { return null; } })
        .filter(Boolean);
      if (frames.length === 0) {
        try {
          const parsed = JSON.parse(text);
          if (parsed?.method && parsed.id === undefined) { this.notifications.push(parsed.method); return null; }
          return parsed;
        } catch { return null; }
      }
      for (const f of frames) if (f.method && f.id === undefined) this.notifications.push(f.method);
      return frames.find((f: any) => expectId !== undefined && f.id === expectId)
        ?? frames.find((f: any) => f.error)
        ?? frames[frames.length - 1];
    } finally { clearTimeout(timer); }
  }
  async request(method: string, params: Record<string, unknown> = {}): Promise<JsonRpcResponse> {
    const id = this.nextId++;
    const r = await this.post(JSON.stringify({ jsonrpc: "2.0", id, method, params }), id);
    if (!r) throw new Error(`no JSON-RPC response from ${this.url} for ${method}`);
    return r;
  }
  async notify(method: string, params: Record<string, unknown> = {}): Promise<void> {
    await this.post(JSON.stringify({ jsonrpc: "2.0", method, params }));
  }
  raw(line: string): Promise<JsonRpcResponse | null> { return this.post(line); }
  drainNotifications(): string[] { const out = this.notifications; this.notifications = []; return out; }
  async close(): Promise<void> {}
}

/** In-process transport for fixture servers and unit tests. */
export class HandlerTransport implements Transport {
  readonly label: string; private nextId = 1; private handler: (msg: any) => any;
  private notifications: string[] = [];
  constructor(handler: (msg: any) => any, label = "in-process fixture") { this.handler = handler; this.label = label; }
  // A handler may return an array of messages to model a server that sends
  // notifications alongside its response, the way a real server can send
  // notifications/tools/list_changed between two list pages.
  private unwrap(r: any): JsonRpcResponse | null {
    if (!Array.isArray(r)) return r ?? null;
    for (const m of r) if (m?.method && m.id === undefined) this.notifications.push(m.method);
    return r.find((m: any) => !(m?.method && m.id === undefined)) ?? null;
  }
  async request(method: string, params: Record<string, unknown> = {}): Promise<JsonRpcResponse> {
    const r = this.unwrap(await this.handler({ jsonrpc: "2.0", id: this.nextId++, method, params }));
    if (!r) throw new Error(`fixture returned no response for ${method}`);
    return r;
  }
  drainNotifications(): string[] { const out = this.notifications; this.notifications = []; return out; }
  async notify(method: string, params: Record<string, unknown> = {}): Promise<void> {
    await this.handler({ jsonrpc: "2.0", method, params });
  }
  async raw(line: string): Promise<JsonRpcResponse | null> {
    try { return this.unwrap(await this.handler(JSON.parse(line))); }
    catch { return this.unwrap(await this.handler({ __raw: line })); }
  }
  async close(): Promise<void> {}
}
