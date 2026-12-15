"""Build a portable Windows archive with a pinned Electron ZIP and a self-contained Jimi build."""
from hashlib import sha256
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
from zipfile import ZipFile, ZIP_DEFLATED

here = Path(__file__).resolve().parent
repo = here.parents[1]
config = json.loads((here / "package.json").read_text(encoding="utf-8"))
version = config["version"]
release = f"EMIMAP-{version}-windows-x64"
electron_digest = "911cf1d9f6f0af55971f53a3e316b5c22706eaba6c54095f976446932c3cfd82"

def digest(path):
    h = sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()

def dotnet_licenses(src, target):
    options = json.loads((src / "JimiMaster.runtimeconfig.json").read_text())["runtimeOptions"]
    frameworks = {row["name"]:row["version"] for row in options["includedFrameworks"]}
    cache = Path(os.environ.get("NUGET_PACKAGES", str(Path.home() / ".nuget/packages")))
    core = cache / "microsoft.netcore.app.runtime.win-x64" / frameworks["Microsoft.NETCore.App"]
    desktop = cache / "microsoft.windowsdesktop.app.runtime.win-x64" / frameworks["Microsoft.WindowsDesktop.App"]
    shutil.copy2(core / "LICENSE.TXT", target / "LICENSE.NET.txt")
    shutil.copy2(core / "THIRD-PARTY-NOTICES.TXT", target / "THIRD-PARTY-NOTICES.NET.txt")
    shutil.copy2(desktop / "LICENSE", target / "LICENSE.WindowsDesktop.txt")
    shutil.copy2(repo / "apps/jimi-desktop/README.md", target / "README-Jimi.md")

def main():
    if len(sys.argv) < 3:
        raise SystemExit("python3 apps/desktop/package.py electron-v45.7.0-win32-x64.zip out/jimi-full [out]")
    archive = Path(sys.argv[1]).resolve(strict=True)
    jimi = Path(sys.argv[2]).resolve(strict=True)
    if digest(archive) != electron_digest:
        raise SystemExit("Electron 45.7.0 Windows x64 发行包校验失败")
    if not all((jimi / name).is_file() for name in ["JimiMaster.exe", "JimiMaster.dll", "coreclr.dll", "System.Windows.Forms.dll"]):
        raise SystemExit("请先发布自包含的 Windows x64 基米大师")
    out = Path(sys.argv[3] if len(sys.argv) > 3 else repo / "out").resolve()
    out.mkdir(exist_ok=True, parents=True)
    zip_out = out / (release + ".zip")
    with TemporaryDirectory(prefix="emimap-win-", dir=out) as folder:
        root = Path(folder) / "EMIMAP"
        with ZipFile(archive) as z:
            z.extractall(root)
        if (root / "version").read_text().strip().lstrip("v") != "45.7.0":
            raise SystemExit("Electron version mismatch")
        subprocess.run(["node", here / "brand.mjs", root / "electron.exe", root / "EMIMAP.exe"], check=True)
        (root / "electron.exe").unlink()
        (root / "resources/default_app.asar").unlink(missing_ok=True)
        app = root / "resources/app"
        app.mkdir()
        for name in ["main.cjs","preload.cjs","service.cjs","icon.png","loading.html"]:
            shutil.copy2(here / name, app / name)
        manifest = {k:v for k,v in config.items() if k not in ["scripts","devDependencies"]}
        (app / "package.json").write_text(json.dumps(manifest, ensure_ascii=False), encoding="utf-8")
        shutil.copytree(here / "lib", app / "lib")
        shutil.copytree(jimi, app / "jimi", ignore=shutil.ignore_patterns("*.pdb"))
        dotnet_licenses(jimi, root)
        shutil.copy2(repo / "LICENSE", root / "LICENSE-EMIMAP.txt")
        shutil.copy2(here / "README.md", root / "README.md")
        subprocess.run(["node", repo / "scripts/assemble-runtime.mjs", app / "runtime", "--desktop"],check=True)
        staged = Path(folder) / (release + ".zip")
        with ZipFile(staged, "w", compression=ZIP_DEFLATED, compresslevel=6) as writer:
            for file in sorted(root.rglob("*")):
                if file.is_symlink():
                    raise ValueError("no symlinks allowed")
                if not file.is_file():
                    continue
                relative = file.relative_to(folder).as_posix()
                if any(p.startswith(".env") or p in ["desktop.json","pgdata",".git"] for p in file.relative_to(root).parts):
                    raise ValueError("private files in staging")
                if len(relative) > 200 or relative.endswith((".jks",".key",".keystore",".pfx",".so",".node")):
                    raise ValueError("incompatible file "+relative)
                writer.write(file, relative)
        with ZipFile(staged) as check:
            if check.testzip() or not all(("EMIMAP/"+f) in check.namelist() for f in [
                "EMIMAP.exe","resources/app/main.cjs","resources/app/jimi/JimiMaster.exe",
                "resources/app/runtime/server.js","resources/app/runtime/public/atlas/countries.geojson",
                "resources/app/runtime/node_modules/@electric-sql/pglite/dist/pglite.wasm",
                "resources/app/runtime/drizzle/0002_bench_leaderboard.sql"]):
                raise ValueError("packaging validation failed")
        staged.replace(zip_out)
    subprocess.run(["node",repo / "scripts/register-client.mjs","windows",zip_out], check=True)

if __name__ == "__main__":
    main()
