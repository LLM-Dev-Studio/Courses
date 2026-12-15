import path from "node:path";

export function resolveCoursesRoot(
  env: NodeJS.ProcessEnv = process.env,
  cwd: string = process.cwd(),
): string {
  const configured = env.COURSES_DIR;
  if (configured && configured.trim() !== "") {
    return path.resolve(configured);
  }
  return path.resolve(cwd, "..", "Courses");
}

export const COURSES_ROOT = resolveCoursesRoot();

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
