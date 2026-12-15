"""从框架依赖的 Windows x64 发布目录创建独立下载包；完整版由桌面端打包脚本内置。"""
import hashlib
import json
import sys
import zipfile
from pathlib import Path
from xml.etree.ElementTree import parse

src = Path(__file__).resolve().parent
root = src.parents[1]
version = parse(src / "src/JimiMaster.csproj").findtext("./PropertyGroup/Version")
release = Path(sys.argv[1]).resolve(strict=True)
output = root / "apps/web/public/downloads"
output.mkdir(parents=True, exist_ok=True)
name = f"JimiMaster-{version}-win-x64.zip"
files = ("JimiMaster.exe", "JimiMaster.dll", "JimiMaster.deps.json", "JimiMaster.runtimeconfig.json")
for f in files[:2]:
    if not (release / f).read_bytes().startswith(b"MZ"):
        raise SystemExit("输入目录中缺少 Windows PE 程序")
if not json.loads((release / files[3]).read_text())["runtimeOptions"].get("frameworks"):
    raise SystemExit("请传入 --self-contained false 生成的文件夹")
with zipfile.ZipFile(output / name, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as package:
    for f in [*(release / filename for filename in files), root / "LICENSE", src / "README.md"]:
        entry = zipfile.ZipInfo(f.name, date_time=(2024, 1, 1, 0, 0, 0))
        entry.compress_type = zipfile.ZIP_DEFLATED
        entry.external_attr = 0o100644 << 16
        package.writestr(entry, f.read_bytes())
digest = hashlib.sha256((output / name).read_bytes()).hexdigest()
manifest = {"version": version, "file": name, "sha256": digest, "size": (output / name).stat().st_size}
(output / "jimi-release.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
print(name, digest)
