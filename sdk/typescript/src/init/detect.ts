import { access, readFile } from "node:fs/promises";
import { join } from "node:path";

export type Framework =
  | "next"
  | "express"
  | "hono"
  | "fastify"
  | "nestjs"
  | "fastapi"
  | "flask"
  | "django"
  | "node"
  | "python"
  | "unknown";

export type Detection = {
  framework: Framework;
  language: "typescript" | "javascript" | "python" | "unknown";
  packageManager: "npm" | "pnpm" | "yarn" | "bun" | "pip";
  srcDir: boolean;
};

async function exists(path: string) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function readJson(path: string): Promise<Record<string, unknown> | null> {
  try {
    return JSON.parse(await readFile(path, "utf8")) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function depNames(pkg: Record<string, unknown> | null) {
  const names = new Set<string>();
  for (const field of ["dependencies", "devDependencies", "peerDependencies"]) {
    const block = pkg?.[field];
    if (block && typeof block === "object") {
      for (const name of Object.keys(block as Record<string, unknown>)) names.add(name);
    }
  }
  return names;
}

async function pythonText(dir: string) {
  const chunks: string[] = [];
  for (const name of ["pyproject.toml", "requirements.txt", "Pipfile", "setup.py"]) {
    try {
      chunks.push(await readFile(join(dir, name), "utf8"));
    } catch {
      // File is absent.
    }
  }
  return chunks.join("\n").toLowerCase();
}

export async function detectProject(dir: string, override?: string): Promise<Detection> {
  const pkg = await readJson(join(dir, "package.json"));
  const names = depNames(pkg);
  const py = await pythonText(dir);
  const srcDir = (await exists(join(dir, "src"))) || (await exists(join(dir, "src", "app")));
  const typescript =
    (await exists(join(dir, "tsconfig.json"))) || names.has("typescript") || (await exists(join(dir, "src", "app")));

  let packageManager: Detection["packageManager"] = "npm";
  if (await exists(join(dir, "pnpm-lock.yaml"))) packageManager = "pnpm";
  else if (await exists(join(dir, "yarn.lock"))) packageManager = "yarn";
  else if ((await exists(join(dir, "bun.lock"))) || (await exists(join(dir, "bun.lockb")))) packageManager = "bun";
  else if (!pkg && py) packageManager = "pip";

  let framework: Framework = "unknown";
  if (names.has("next")) framework = "next";
  else if (names.has("@nestjs/core")) framework = "nestjs";
  else if (names.has("hono")) framework = "hono";
  else if (names.has("fastify")) framework = "fastify";
  else if (names.has("express")) framework = "express";
  else if (pkg) framework = "node";
  else if (py.includes("fastapi")) framework = "fastapi";
  else if (py.includes("flask")) framework = "flask";
  else if (py.includes("django")) framework = "django";
  else if (py || (await exists(join(dir, "main.py"))) || (await exists(join(dir, "app.py")))) framework = "python";

  if (override) {
    const allowed: Framework[] = [
      "next",
      "express",
      "hono",
      "fastify",
      "nestjs",
      "fastapi",
      "flask",
      "django",
      "node",
      "python",
      "unknown",
    ];
    if (!allowed.includes(override as Framework)) {
      throw new Error(`Unknown framework ${override}.`);
    }
    framework = override as Framework;
  }

  const language: Detection["language"] =
    framework === "fastapi" || framework === "flask" || framework === "django" || framework === "python"
      ? "python"
      : typescript
        ? "typescript"
        : pkg
          ? "javascript"
          : "unknown";

  return { framework, language, packageManager, srcDir };
}
