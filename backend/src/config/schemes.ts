/**
 * Loads schemes.yaml. Every leaf parameter is { value, source, verified }.
 * Code reads scheme values only through `cfg.v("dotted.path")`; no scheme value is
 * hard-coded anywhere else.
 */
import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { BACKEND_DIR } from "../settings.js";

export const SCHEMES_PATH = path.join(BACKEND_DIR, "src", "config", "schemes.yaml");

export interface Leaf<T = unknown> {
  value: T;
  source: string;
  /** Checked against the official document by a team member (see the note at the top of schemes.yaml). */
  verified: boolean;
  /** Where the value is in the scheme's official document in data/schemes: the PDF page (null for a web page), and words found there. */
  checked?: { page: number | null; quote: string };
}

const isLeaf = (n: unknown): n is Leaf =>
  typeof n === "object" && n !== null && !Array.isArray(n) && "value" in (n as object);

export class SchemeConfig {
  constructor(readonly raw: Record<string, unknown>) {}

  node(p: string): unknown {
    let cur: unknown = this.raw;
    for (const part of p.split(".")) {
      if (typeof cur !== "object" || cur === null || !(part in (cur as object))) {
        throw new Error(`schemes.yaml has no parameter '${p}'`);
      }
      cur = (cur as Record<string, unknown>)[part];
    }
    return cur;
  }

  v<T = number>(p: string): T {
    const n = this.node(p);
    if (!isLeaf(n)) throw new Error(`'${p}' is a group, not a parameter`);
    return n.value as T;
  }

  leaf(p: string): Leaf {
    const n = this.node(p);
    if (!isLeaf(n)) throw new Error(`'${p}' is a group, not a parameter`);
    return n;
  }

  source(p: string): string {
    return this.leaf(p).source;
  }

  /** Where this value is in the official document, if it is there. */
  checked(p: string): Leaf["checked"] | null {
    const n = this.node(p);
    return isLeaf(n) ? (n.checked ?? null) : null;
  }

  leaves(): Array<[string, Leaf]> {
    const out: Array<[string, Leaf]> = [];
    const walk = (prefix: string, n: unknown) => {
      if (isLeaf(n)) out.push([prefix, n]);
      else if (typeof n === "object" && n !== null)
        for (const [k, c] of Object.entries(n)) walk(prefix ? `${prefix}.${k}` : k, c);
    };
    walk("", this.raw);
    return out;
  }
}

export function loadConfig(file = SCHEMES_PATH): SchemeConfig {
  return new SchemeConfig(YAML.parse(fs.readFileSync(file, "utf8")));
}

let cached: SchemeConfig | null = null;
export function getConfig(): SchemeConfig {
  if (!cached) cached = loadConfig();
  return cached;
}
