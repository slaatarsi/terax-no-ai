import { expect, it } from "vitest";
import { resolveToolPath } from "./openFile";

it.each([
  ["src/a.ts", "C:\\work\\app", "C:/work/app/src/a.ts"],
  ["src\\a.ts", "C:/work/app/", "C:/work/app/src/a.ts"],
  ["..\\b\\.\\a.ts", "C:/work/app", "C:/work/b/a.ts"],
  ["D:\\x\\a.ts", "C:/work/app", "D:/x/a.ts"],
  ["D:/x/a.ts", "C:/work/app", "D:/x/a.ts"],
  ["/d/x/a.ts", "C:/work/app", "D:/x/a.ts"],
  ["/mnt/d/x/a.ts", "C:/work/app", "D:/x/a.ts"],
  ["a.ts", "\\\\server\\share\\app", "//server/share/app/a.ts"],
  ["~/a.ts", "C:/work/app", "/home/me/a.ts"],
  ["src/a.ts", "/work/app", "/work/app/src/a.ts"],
  ["../../../../a.ts", "/work/app", "/a.ts"],
  ["/etc/hosts", "/work/app", "/etc/hosts"],
  ["/mnt/d/a.ts", "/work/app", "/mnt/d/a.ts"],
  ["odd\\name", "/work/app", "/work/app/odd\\name"],
  ["~x/a.ts", "/work/app", "/work/app/~x/a.ts"],
])("resolves %s in %s", (path, cwd, expected) => {
  expect(resolveToolPath(path, cwd, "/home/me")).toBe(expected);
});
