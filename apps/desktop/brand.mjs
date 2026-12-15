import { readFileSync, writeFileSync } from "node:fs";
import { NtExecutable, NtExecutableResource, Data, Resource } from "resedit";
const [input, output] = process.argv.slice(2);
const { version } = JSON.parse(
  readFileSync(new URL("./package.json", import.meta.url)),
);
const [major, minor, patch] = version.split("-")[0].split(".").map(Number);
const executable = NtExecutable.from(readFileSync(input), { ignoreCert: true });
const res = NtExecutableResource.from(executable);
const icon = Data.IconFile.from(
  readFileSync(new URL("./emimap.ico", import.meta.url)),
);
const groups = Resource.IconGroupEntry.fromEntries(res.entries);
if (!groups.length) throw new Error("Electron icon group missing");
for (const group of groups)
  Resource.IconGroupEntry.replaceIconsForResource(
    res.entries,
    group.id,
    group.lang,
    icon.icons.map((item) => item.data),
  );
const info = Resource.VersionInfo.fromEntries(res.entries);
for (const entry of info) {
  entry.setFileVersion(major, minor, patch, 1, 1033);
  entry.setProductVersion(major, minor, patch, 1, 1033);
  for (const lang of entry.getAllLanguagesForStringValues()) {
    entry.setStringValues(lang, {
      FileDescription: "EMIMAP Desktop",
      CompanyName: "EMIMAP contributors",
      ProductName: "EMIMAP",
      FileVersion: version,
      ProductVersion: version,
      InternalName: "EMIMAP",
      OriginalFilename: "EMIMAP.exe",
      LegalCopyright:
        "Copyright (c) YuanYcc and EMIMAP contributors. Electron contributors. See licenses.",
    });
  }
  entry.outputToResourceEntries(res.entries);
}
res.outputResource(executable);
const binary = Buffer.from(executable.generate());
const check = NtExecutableResource.from(NtExecutable.from(binary));
if (
  !Resource.VersionInfo.fromEntries(check.entries).length ||
  !Resource.IconGroupEntry.fromEntries(check.entries).length ||
  !binary.includes(Buffer.from("EMIMAP.exe", "utf16le"))
)
  throw new Error("Windows resource check failed");
writeFileSync(output, binary, { flag: "wx" });
