// Run via pnpm test:native-interop with JDK 21 and .NET 10. Neither a device
// nor a Windows installation is needed to exercise the actual serializers.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseLibraryFile } from "@/lib/library/model";
import { android, windows } from "./native-samples";

function run(command: string, args: string[]) {
  return execFileSync(command, args, {
    encoding: "utf8",
    timeout: 180000,
    windowsHide: true,
  }).trim();
}
const classes = mkdtempSync(join(tmpdir(), "emimap-native-"));
try {
  const mobile = resolve("../android");
  const src = join(mobile, "src/org/emimap/android");
  run("javac", [
    "-encoding",
    "UTF-8",
    "--release",
    "8",
    "-Xlint:-options",
    "-d",
    classes,
    ...["BenchEngine", "Sites", "WebDocument", "NativeExport"].map((n) =>
      join(src, n + ".java"),
    ),
    join(mobile, "tests/CoreTests.java"),
  ]);
  const phone = run("java", [
    "-cp",
    classes,
    "org.emimap.android.CoreTests",
    "--sample",
  ]);
  const desktop = run("dotnet", [
    "run",
    "--project",
    resolve("../jimi-desktop/tests"),
    "-c",
    "Release",
    "--",
    "--sample",
  ])
    .split(/\r?\n/)
    .at(-1)!;
  for (const [raw, expected] of [
    [phone, android],
    [desktop, windows],
  ] as const) {
    assert.deepEqual(parseLibraryFile(raw), {
      kind: "native",
      sample: expected,
    });
    console.log(expected.suite, "导出与资料库读取一致");
  }
} finally {
  rmSync(classes, { recursive: true, force: true, maxRetries: 3 });
}
