import path from "node:path";

import { resolveCoursesRoot } from "@/lib/course-paths";

describe("resolveCoursesRoot", () => {
  it("uses COURSES_DIR when it is set", () => {
    expect(resolveCoursesRoot({ COURSES_DIR: "/courses" }, "/app")).toBe(
      path.resolve("/courses"),
    );
  });

  it("falls back to <cwd>/../courses when COURSES_DIR is absent", () => {
    expect(resolveCoursesRoot({}, "/app/site")).toBe(
      path.resolve("/app/site", "..", "Courses"),
    );
  });

  it("ignores a blank COURSES_DIR", () => {
    expect(resolveCoursesRoot({ COURSES_DIR: "   " }, "/app/site")).toBe(
      path.resolve("/app/site", "..", "Courses"),
    );
  });
});
