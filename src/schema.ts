import type { Violation } from "./types.ts";
const v = (code: string, message: string, path: string, severity: "error" | "warning" = "error"): Violation =>
  ({ code, severity, check: "tools/list", message, path });

/** Validate one tool's inputSchema as a JSON Schema object schema. */
export function validateInputSchema(schema: any, path: string): Violation[] {
  const out: Violation[] = [];
  if (!schema || typeof schema !== "object" || Array.isArray(schema)) {
    out.push(v("tool.schema_missing", "inputSchema must be a JSON Schema object", path)); return out;
  }
  if (schema.type !== "object") out.push(v("tool.schema_type", `inputSchema.type must be "object", got ${JSON.stringify(schema.type)}`, path));
  const rawProps = schema.properties;
  if (rawProps !== undefined && (typeof rawProps !== "object" || rawProps === null || Array.isArray(rawProps)))
    out.push(v("tool.schema_properties", "inputSchema.properties must be an object", path));
  // An array here used to be walked by index, inventing properties named
  // "0", "1" and bogus description warnings on top of the real error.
  const props = rawProps && typeof rawProps === "object" && !Array.isArray(rawProps) ? rawProps : {};
  const propNames = Object.keys(props);
  if (schema.required !== undefined) {
    if (!Array.isArray(schema.required) || schema.required.some((r: any) => typeof r !== "string"))
      out.push(v("tool.schema_required_type", "inputSchema.required must be an array of strings", path));
    else {
      const seenRequired = new Set<string>();
      for (const r of schema.required) {
        // JSON Schema requires required entries to be unique; a repeated
        // name is a malformed schema some validators reject outright.
        if (seenRequired.has(r)) out.push(v("tool.schema_required_duplicate", `required property "${r}" is listed more than once`, path));
        seenRequired.add(r);
        if (!propNames.includes(r)) out.push(v("tool.schema_required_unknown", `required property "${r}" is not declared in properties`, path));
      }
    }
  }
  for (const [name, sub] of Object.entries<any>(props)) {
    if (!sub || typeof sub !== "object" || Array.isArray(sub)) { out.push(v("tool.schema_property_type", `property "${name}" schema must be an object`, `${path}.${name}`)); continue; }
    if (sub.type !== undefined && !["string","number","integer","boolean","object","array","null"].includes(sub.type) &&
        // An empty type array passes every() vacuously, but JSON Schema
        // requires at least one type name in the array form.
        !(Array.isArray(sub.type) && sub.type.length > 0 && sub.type.every((t: string) => ["string","number","integer","boolean","object","array","null"].includes(t))))
      out.push(v("tool.schema_property_bad_type", `property "${name}" has invalid JSON Schema type ${JSON.stringify(sub.type)}`, `${path}.${name}`));
    if (!sub.description) out.push(v("tool.property_no_description", `property "${name}" has no description; agents guess its meaning`, `${path}.${name}`, "warning"));
  }
  return out;
}

export function validateTools(tools: any): Violation[] {
  const out: Violation[] = [];
  if (!Array.isArray(tools)) return [v("tools.not_array", "tools/list result.tools must be an array", "tools")];
  const seen = new Set<string>();
  tools.forEach((tool: any, i: number) => {
    const path = `tools[${i}]`;
    if (!tool || typeof tool !== "object") { out.push(v("tool.not_object", "tool entry must be an object", path)); return; }
    if (typeof tool.name !== "string" || !tool.name) out.push(v("tool.name_missing", "tool.name is required", path));
    else {
      if (!/^[A-Za-z0-9_.-]{1,128}$/.test(tool.name)) out.push(v("tool.name_invalid", `tool name "${tool.name}" contains characters outside [A-Za-z0-9_.-]`, path));
      if (seen.has(tool.name)) out.push(v("tool.name_duplicate", `duplicate tool name "${tool.name}"`, path));
      seen.add(tool.name);
    }
    if (!tool.description || typeof tool.description !== "string" || tool.description.trim().length < 10)
      out.push(v("tool.description_weak", `tool "${tool.name ?? i}" needs a description of at least 10 characters`, path, "warning"));
    out.push(...validateInputSchema(tool.inputSchema, `${path}.inputSchema`));
  });
  return out;
}

export function validateResources(resources: any): Violation[] {
  const out: Violation[] = [];
  if (!Array.isArray(resources)) return [{ code: "resources.not_array", severity: "error", check: "resources/list", message: "result.resources must be an array" }];
  const seen = new Set<string>();
  resources.forEach((r: any, i: number) => {
    const path = `resources[${i}]`;
    if (!r?.uri || typeof r.uri !== "string") out.push({ code: "resource.uri_missing", severity: "error", check: "resources/list", message: "resource.uri is required", path });
    else {
      try { new URL(r.uri); } catch { out.push({ code: "resource.uri_invalid", severity: "error", check: "resources/list", message: `resource uri "${r.uri}" is not a valid URI`, path }); }
      if (seen.has(r.uri)) out.push({ code: "resource.uri_duplicate", severity: "error", check: "resources/list", message: `duplicate resource uri "${r.uri}"`, path });
      seen.add(r.uri);
    }
    if (!r?.name) out.push({ code: "resource.name_missing", severity: "warning", check: "resources/list", message: "resource.name is missing", path });
  });
  return out;
}

export function validatePrompts(prompts: any): Violation[] {
  const out: Violation[] = [];
  if (!Array.isArray(prompts)) return [{ code: "prompts.not_array", severity: "error", check: "prompts/list", message: "result.prompts must be an array" }];
  const seen = new Set<string>();
  prompts.forEach((p: any, i: number) => {
    const path = `prompts[${i}]`;
    if (!p?.name) out.push({ code: "prompt.name_missing", severity: "error", check: "prompts/list", message: "prompt.name is required", path });
    else { if (seen.has(p.name)) out.push({ code: "prompt.name_duplicate", severity: "error", check: "prompts/list", message: `duplicate prompt "${p.name}"`, path }); seen.add(p.name); }
    // arguments must be an array: an object here used to throw inside the
    // validator (surfacing as a misleading transport.failure), and a bare
    // string iterated character by character into bogus violations.
    if (p?.arguments !== undefined && !Array.isArray(p.arguments))
      out.push({ code: "prompt.arguments_not_array", severity: "error", check: "prompts/list", message: `prompt arguments must be an array, got ${JSON.stringify(p.arguments)}`, path });
    else for (const a of p?.arguments ?? [])
      if (!a?.name || typeof a.name !== "string") out.push({ code: "prompt.argument_name_missing", severity: "error", check: "prompts/list", message: "prompt argument needs a name", path });
  });
  return out;
}
