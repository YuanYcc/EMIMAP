#!/usr/bin/env python3
"""Build with stock Android tools. No dependencies are resolved during the build."""
import argparse
import json
import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path
from xml.etree import ElementTree
from zipfile import ZipFile, ZIP_DEFLATED

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
SDK = Path(os.environ.get("ANDROID_HOME", os.environ.get("ANDROID_SDK_ROOT", ".")))
TOOLS = SDK / "build-tools" / "36.0.0"
ANDROID = SDK / "platforms/android-36/android.jar"
VERSION = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
SRC = HERE / "src/org/emimap/android"


def tool(binary):
    executable = shutil.which(binary, path=str(TOOLS))
    if not executable:
        raise SystemExit(f"Android Build Tools 36.0.0 中未找到 {binary}，请核对 ANDROID_HOME。")
    return executable


def run(*args, capture=False):
    return subprocess.run([str(arg) for arg in args], check=True, encoding="utf-8",
                          stdout=subprocess.PIPE if capture else None).stdout


def test(directory):
    tests = directory / "tests"
    tests.mkdir()
    run("javac", "-encoding", "UTF-8", "--release", "8", "-Xlint:-options", "-d", tests,
        SRC / "BenchEngine.java", SRC / "NativeExport.java", SRC / "Sites.java", SRC / "WebDocument.java",
        HERE / "tests/CoreTests.java")
    run("java", "-ea", "-cp", tests, "org.emimap.android.CoreTests")


def build(temp, args):
    manifest = HERE / "AndroidManifest.xml"
    declared = ElementTree.parse(manifest).getroot().get("{http://schemas.android.com/apk/res/android}versionName")
    if declared != VERSION:
        raise SystemExit("AndroidManifest.xml 的版本与 package.json 不符。")
    if not ANDROID.is_file():
        raise SystemExit("请设置 ANDROID_HOME 并安装 Android API 36 与 Build Tools 36.0.0。")
    if not args.keystore or not args.keystore.is_file() or not os.environ.get("EMIMAP_KEY_PASS"):
        raise SystemExit("签名需要 --keystore 和环境变量 EMIMAP_KEY_PASS。")

    assets, generated, classes, dex = [temp / name for name in ("assets", "java", "classes", "dex")]
    for folder in (assets, generated, classes, dex):
        folder.mkdir()
    shutil.copyfile(ROOT / "LICENSE", assets / "LICENSE.txt")
    compiled = temp / "resources.zip"
    base, aligned = temp / "app.apk", temp / "aligned.apk"
    run(tool("aapt2"), "compile", "--dir", HERE / "res", "-o", compiled)
    # Keep the development signer and local history isolated from future stable installs.
    extra = ["--rename-manifest-package", "org.emimap.android.preview"] if "-" in VERSION else []
    run(tool("aapt2"), "link", "-I", ANDROID, "--manifest", manifest, "--java", generated,
        *extra, "-A", assets, "-o", base, compiled)
    sources = sorted((HERE / "src").rglob("*.java")) + sorted(generated.rglob("*.java"))
    run("javac", "-encoding", "UTF-8", "--release", "8", "-Xlint:-options",
        "-classpath", ANDROID, "-d", classes, *sources)
    archive = temp / "classes.jar"
    with ZipFile(archive, "w", ZIP_DEFLATED) as jar:
        for f in sorted(classes.rglob("*.class")):
            jar.write(f, f.relative_to(classes).as_posix())
    run(tool("d8"), "--release", "--min-api", "26", "--lib", ANDROID, "--output", dex, archive)
    with ZipFile(base, "a", ZIP_DEFLATED) as output:
        output.write(dex / "classes.dex", "classes.dex")
    run(tool("zipalign"), "-f", "-P", "16", "4", base, aligned)
    name = f"EMIMAP-{VERSION}-android.apk"
    signed = temp / name
    run(tool("apksigner"), "sign", "--ks", args.keystore, "--ks-key-alias", args.alias,
        "--ks-pass", "env:EMIMAP_KEY_PASS", "--v4-signing-enabled", "false", "--out", signed, aligned)
    verified = run(tool("apksigner"), "verify", "--verbose", "--print-certs", signed, capture=True)
    print(verified)
    digest = re.search(r"Signer #1 certificate SHA-256 digest: ([a-fA-F0-9]{64})", verified)
    if not digest:
        raise SystemExit("无法核验证书摘要。")
    run(tool("zipalign"), "-c", "-P", "16", "4", signed)
    permissions = run(tool("aapt"), "dump", "permissions", signed, capture=True)
    print(permissions)
    expected = "org.emimap.android.preview" if "-" in VERSION else "org.emimap.android"
    if "package: " + expected + "\n" not in permissions:
        raise SystemExit("应用包名与版本渠道不一致。")
    if re.findall("uses-permission[^']*'([^']+)'", permissions) != ["android.permission.INTERNET"]:
        raise SystemExit("应用权限发生变化，请复核。")
    args.out.mkdir(parents=True, exist_ok=True)
    target = args.out / name
    temp_file = target.with_suffix(".apk.tmp")
    shutil.copyfile(signed, temp_file)
    temp_file.replace(target)
    print(target)
    if args.register:
        run("node", ROOT / "scripts/register-client.mjs", "android", target, digest.group(1))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--test-only", action="store_true")
    parser.add_argument("--keystore", type=Path)
    parser.add_argument("--alias", default="emimap")
    parser.add_argument("--out", type=Path, default=ROOT / "out")
    parser.add_argument("--register", action="store_true", help="更新本机 Web 下载清单，不联网")
    options = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="emimap-android-") as folder:
        test(Path(folder))
        if not options.test_only:
            build(Path(folder), options)
