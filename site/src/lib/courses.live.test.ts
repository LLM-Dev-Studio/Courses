import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, vi } from "vitest";

let tmpDir: string;

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "courses-live-"));
  // course-paths.ts reads COURSES_DIR at import time, so stub env BEFORE importing.
  vi.resetModules();
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("COURSES_DIR", tmpDir);
});

afterEach(() => {
  vi.unstubAllEnvs();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

it("reflects newly added courses without a restart, even in production", async () => {
  fs.mkdirSync(path.join(tmpDir, "Course A"));

  const { listCourses } = await import("@/lib/courses");
  expect(await listCourses()).toHaveLength(1);

  fs.mkdirSync(path.join(tmpDir, "Course B"));
  expect(await listCourses()).toHaveLength(2);
});
