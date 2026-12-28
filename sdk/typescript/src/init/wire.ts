import { access, readdir } from "node:fs/promises";
import { join, relative } from "node:path";
import type { Detection } from "./detect";
import { helperSource } from "./helpers";
import { readText, writeText } from "./files";

export type WireResult = {
  helperPath: string;
  wired: string[];
  needsReview: string[];
};

const SKIP_DIRS = new Set(["node_modules", ".git", ".next", "dist", "build", "coverage", ".venv", "venv"]);

async function exists(path: string) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function walk(dir: string, files: string[] = []) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return files;
  }
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) await walk(path, files);
      continue;
    }
    files.push(path);
  }
  return files;
}

function customerExpr(source: string) {
  if (/\bcustomerId\b/.test(source)) return "String(customerId)";
  if (/\bcustomer_id\b/.test(source)) return "String(customer_id)";
  if (/req\.body\.customerId\b/.test(source)) return "String(req.body.customerId)";
  if (/req\.body\.customer_id\b/.test(source)) return "String(req.body.customer_id)";
  return null;
}

function importPath(fromFile: string, helperPath: string, language: Detection["language"]) {
  const fromDir = fromFile.split("/").slice(0, -1).join("/");
  let rel = relative(fromDir, helperPath).replaceAll("\\", "/");
  if (!rel.startsWith(".")) rel = `./${rel}`;
  if (language === "typescript") rel = rel.replace(/\.tsx?$/, "");
  return rel;
}

function logCall(customer: string, action: string, resource: string) {
  return `    await logCustomerAction({
      log: ${customer},
      actor_type: "human",
      actor_id: "app",
      action: "${action}",
      resource: "${resource}",
      outcome: "executed",
    });`;
}

function alreadyWired(source: string) {
  return source.includes("logCustomerAction") || source.includes("log_customer_action") || source.includes("log_action");
}

function insertImport(source: string, statement: string) {
  if (source.includes(statement)) return source;
  const lines = source.split("\n");
  let index = 0;
  if (lines[0]?.startsWith('"use ') || lines[0]?.startsWith("'use ")) index = 1;
  while (index < lines.length && (lines[index].startsWith("import ") || lines[index].trim() === "")) index += 1;
  lines.splice(index, 0, statement);
  return lines.join("\n");
}

function patchReturns(source: string, call: string) {
  const pattern = /^(\s*)return\b/gm;
  const inserts: Array<{ index: number; indent: string }> = [];
  for (const match of source.matchAll(pattern)) {
    const lineStart = match.index ?? 0;
    const lineEnd = source.indexOf("\n", lineStart);
    const line = source.slice(lineStart, lineEnd === -1 ? source.length : lineEnd);
    if (/status:\s*[45]\d\d/.test(line) || /,\s*[45]\d\d\s*\)/.test(line)) continue;
    inserts.push({ index: lineStart, indent: match[1] ?? "" });
  }
  if (!inserts.length) return source;
  let next = source;
  for (const insert of inserts.reverse()) {
    const lines = call.split("\n");
    const base = lines[0]?.match(/^\s*/)?.[0].length ?? 0;
    const indented = lines
      .map((line) => {
        if (!line.trim()) return line;
        const relative = (line.match(/^\s*/)?.[0].length ?? 0) - base;
        return `${insert.indent}${" ".repeat(Math.max(0, relative))}${line.trimStart()}`;
      })
      .join("\n");
    next = `${next.slice(0, insert.index)}${indented}\n${next.slice(insert.index)}`;
  }
  return next;
}

async function helperFile(dir: string, detection: Detection) {
  if (detection.language === "python") return join(dir, "lognes_log.py");
  const ext = detection.language === "javascript" ? "js" : "ts";
  if (detection.framework === "next") {
    const srcApp = (await exists(join(dir, "src", "app"))) || (await exists(join(dir, "src", "app", "page.tsx")));
    return srcApp ? join(dir, "src", "lib", `lognes.${ext}`) : join(dir, "lib", `lognes.${ext}`);
  }
  return join(dir, detection.srcDir ? "src" : ".", `lognes.${ext}`);
}

async function wireJsLike(options: {
  dir: string;
  detection: Detection;
  helperPath: string;
  files: string[];
  mutating: (path: string, source: string) => boolean;
}) {
  const wired: string[] = [];
  const needsReview: string[] = [];
  for (const file of options.files) {
    const source = await readText(file);
    if (!source || !options.mutating(file, source) || alreadyWired(source)) continue;
    const customer = customerExpr(source);
    const rel = relative(options.dir, file);
    if (!customer) {
      needsReview.push(rel);
      continue;
    }
    const spec = importPath(file, options.helperPath, options.detection.language);
    const imported = insertImport(source, `import { logCustomerAction } from "${spec}";`);
    const patched = patchReturns(imported, logCall(customer, rel, rel));
    if (patched === imported) {
      needsReview.push(rel);
      continue;
    }
    await writeText(file, patched);
    wired.push(rel);
  }
  return { wired, needsReview };
}

async function wirePython(options: { dir: string; files: string[] }) {
  const wired: string[] = [];
  const needsReview: string[] = [];
  for (const file of options.files) {
    if (!file.endsWith(".py") || file.endsWith("lognes_log.py")) continue;
    const source = await readText(file);
    if (!source) continue;
    if (!/@(app|router)\.(post|put|patch|delete)\(/.test(source) && !/def (post|put|patch|delete)\(/.test(source)) continue;
    if (alreadyWired(source)) continue;
    const rel = relative(options.dir, file);
    if (!/\bcustomer_id\b/.test(source)) {
      needsReview.push(rel);
      continue;
    }
    const imported = source.includes("from lognes_log import log_customer_action")
      ? source
      : `from lognes_log import log_customer_action\n${source}`;
    const patched = imported.replace(/^(\s*)return\b/gm, (line, indent: string) => {
      return `${indent}log_customer_action(log=str(customer_id), actor_type="human", actor_id="app", action="${rel}", resource="${rel}", outcome="executed")\n${line}`;
    });
    if (patched === imported) {
      needsReview.push(rel);
      continue;
    }
    await writeText(file, patched);
    wired.push(rel);
  }
  return { wired, needsReview };
}

export async function wireProject(options: {
  dir: string;
  detection: Detection;
  apiUrl: string;
}): Promise<WireResult> {
  const { dir, detection, apiUrl } = options;
  const resolvedHelper = await helperFile(dir, detection);
  if (!(await readText(resolvedHelper))) {
    await writeText(
      resolvedHelper,
      helperSource({
        language: detection.language === "python" ? "python" : detection.language === "javascript" ? "javascript" : "typescript",
        apiUrl,
      }),
    );
  }

  const files = await walk(dir);
  const result =
    detection.language === "python"
      ? await wirePython({ dir, files })
      : detection.framework === "next"
        ? await wireJsLike({
            dir,
            detection,
            helperPath: resolvedHelper,
            files,
            mutating: (path, source) =>
              /(?:^|\/)route\.(t|j)sx?$/.test(path) && /export\s+(async\s+)?function\s+(POST|PUT|PATCH|DELETE)\b/.test(source),
          })
        : await wireJsLike({
            dir,
            detection,
            helperPath: resolvedHelper,
            files,
            mutating: (_path, source) => /\.(post|put|patch|delete)\s*\(/.test(source),
          });

  return { helperPath: relative(dir, resolvedHelper), ...result };
}
