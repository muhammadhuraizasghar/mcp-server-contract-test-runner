export type Severity = "error" | "warning";
export interface Violation { code: string; severity: Severity; check: string; message: string; path?: string; }
export interface CheckResult { name: string; status: "pass" | "fail" | "skip"; durationMs: number; violations: Violation[]; detail?: string; }
export interface ComplianceReport {
  server: string; startedAt: string; durationMs: number;
  summary: { checks: number; passed: number; failed: number; skipped: number; errors: number; warnings: number; compliant: boolean };
  checks: CheckResult[];
}
export interface JsonRpcResponse { jsonrpc?: string; id?: number | string | null; method?: string; result?: any; error?: { code: number; message: string; data?: any }; }
export interface Transport {
  request(method: string, params?: Record<string, unknown>): Promise<JsonRpcResponse>;
  notify(method: string, params?: Record<string, unknown>): Promise<void>;
  raw(line: string): Promise<JsonRpcResponse | null>;
  /** Notification methods received since the last drain, if the transport surfaces them. */
  drainNotifications?(): string[];
  close(): Promise<void>;
  readonly label: string;
}
export interface RunnerOptions {
  timeoutMs?: number; protocolVersion?: string;
  callTool?: { name: string; arguments?: Record<string, unknown> };
  expectTools?: string[];
}
export const SUPPORTED_PROTOCOLS = ["2024-11-05", "2025-03-26", "2025-06-18", "2025-11-25"];
