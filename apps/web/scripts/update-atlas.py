"""将 Natural Earth 1:50m 国家与湖泊数据转换为运行时底图。

用法：python apps/web/scripts/update-atlas.py countries.geojson lakes.geojson [populated_places.geojson]
原始数据来自 Natural Earth（公有领域）。
"""
import argparse
import hashlib
import json
import re
from tempfile import TemporaryDirectory
from pathlib import Path

root = Path(__file__).resolve().parents[1] / "public/atlas"
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("sources", nargs="+", type=Path, metavar="GEOJSON")
parser.add_argument("--version", help="首次导入新版本时填写对应的 Natural Earth 版本，须提供全部三个文件")
parser.add_argument("--check", action="store_true", help="对照已提交的版本及产物，仅读取")
args = parser.parse_args()
inputs = args.sources
manifest_path = root / "manifest.json"
previous = json.loads(manifest_path.read_text(encoding="utf-8"))
version = args.version or previous["version"]
if not re.fullmatch(r"[0-9]{1,3}(?:\.[0-9]{1,3}){2}", version):
    parser.error("请填写三段数字组成的上游版本号")
if len(inputs) not in (2, 3) or (version != previous["version"] and len(inputs) != 3):
    parser.error("重建需提供国家与湖泊。版本更新需再提供 1:10m 地名原件")
if args.check and version != previous["version"]:
    parser.error("--check 仅用于已登记版本")
raw_files = [f.read_bytes() for f in inputs]
records = [{"name": f.name, "sha256": hashlib.sha256(raw).hexdigest()}
           for f, raw in zip(inputs, raw_files)]
if version == previous["version"]:
    if records != previous["sourceFiles"][:len(records)]:
        parser.error("原件名称或 SHA-256 与已登记的版本不符，未写入。请核对原始文件、顺序及上游版本")
elif [f.name for f in inputs] != [row["name"] for row in previous["sourceFiles"]]:
    parser.error("新版本文件名与预期的 Natural Earth 图层不符")
layers = [json.loads(raw)["features"] for raw in raw_files]
if not all(layers):
    parser.error("发现空图层，未写入")
outputs = {}


def emit(name, text):
    outputs[name] = text.encode("utf-8")



def round_coordinates(coordinates):
    if isinstance(coordinates[0], (int, float)):
        return [round(coordinates[0], 3), round(coordinates[1], 3)]
    return [round_coordinates(child) for child in coordinates]


def country_info(props):
    code = props.get("ISO_A2_EH") or ""
    return {"code": code if len(code) == 2 else "", "label": props.get("NAME_ZH") or props.get("NAME_EN") or props.get("NAME")}


def load_features(features, name_field):
    return [{
        "type": "Feature",
        "properties": {"name": feature["properties"].get(name_field) or "",
                       **(country_info(feature["properties"]) if name_field == "NAME" else {})},
        "geometry": {
            "type": feature["geometry"]["type"],
            "coordinates": round_coordinates(feature["geometry"]["coordinates"]),
        },
    } for feature in features if feature.get("geometry")]


def paths(features):
    for feature in features:
        geometry = feature["geometry"]
        polygons = geometry["coordinates"] if geometry["type"] == "MultiPolygon" else [geometry["coordinates"]]
        for polygon in polygons:
            rings = ["M" + " ".join(f"{lon + 180:.2f},{90 - lat:.2f}" for lon, lat in ring) + "Z" for ring in polygon]
            yield '<path d="' + "".join(rings) + '"/>'


countries = load_features(layers[0], "NAME")
lakes = load_features(layers[1], "name")
for name, features in [("countries", countries), ("lakes", lakes)]:
    data = {"type": "FeatureCollection", "features": features}
    emit(f"{name}.geojson", json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n")

svg = '''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 180">
<style>
:root{color-scheme:light dark}.land{fill:#f5f8f6;stroke:#9eb6c5}.lakes{fill:#c8e2f6}
@media(prefers-color-scheme:dark){.land{fill:#213e52;stroke:#456683}.lakes{fill:#0c2943}}
</style>
<g class="land" stroke-width=".22" stroke-linejoin="round" fill-rule="evenodd">
''' + "\n".join(paths(countries)) + '</g><g class="lakes" fill-rule="evenodd">\n' + "\n".join(paths(lakes)) + "</g></svg>\n"
emit("world.svg", svg)

if len(layers) == 3:
    # 1:10,000,000 表示制图比例尺。
    regions = {f["properties"]["ADM0_A3"]: country_info(f["properties"])
               for f in layers[0]}
    regions_index = []
    for f in layers[0]:
        p = f["properties"]
        region = country_info(p)
        if not region["code"] or p["ADM0_A3"] in ("IOA", "ATC"):
            continue
        regions_index.append({**region, "english": p["NAME_EN"] or p["NAME"], "iso3": p["ADM0_A3"],
                              "lat": round(p["LABEL_Y"], 5), "lon": round(p["LABEL_X"], 5)})
    regions_index.sort(key=lambda entry: entry["code"])
    emit("regions.json", json.dumps(regions_index, ensure_ascii=False, separators=(",", ":")) + "\n")
    cities = []
    for f in layers[2]:
        p = f["properties"]
        lon, lat = f["geometry"]["coordinates"][:2]
        if not (-90 <= lat <= 90 and -180 <= lon <= 180):
            raise ValueError("坐标超出 WGS84 范围")
        region = regions.get(p["ADM0_A3"], {})
        name = p.get("NAME_ZH") or p.get("NAME_EN") or p["NAME"]
        english = p.get("NAME_EN") or p["NAME"]
        aliases = sorted(set(filter(None, [p.get("NAME"), p.get("NAMEASCII"), p.get("NAMEALT")])) - {name, english})
        cities.append({
            "id": "ne-" + str(p["NE_ID"]), "name": name, "en": english,
            "aka": " ".join(aliases)[:150], "region": region.get("label") or p.get("ADM0NAME") or "",
            "code": region.get("code") or "", "area": p.get("ADM1NAME") or "",
            "lat": round(lat, 6), "lon": round(lon, 6), "rank": p["SCALERANK"],
        })
    cities.sort(key=lambda item: (item["rank"], item["id"]))
    emit("cities.json", json.dumps(cities, ensure_ascii=False, separators=(",", ":")) + "\n")
    manifest = {"source": "Natural Earth", "version": version, "license": "Public domain",
                "sourceFiles": records,
                "counts": {"cities": len(cities), "countries": len(countries), "lakes": len(lakes)}}
    emit("manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2) + "\n")

# 所有图层和坐标均转换完成后再写入，最后发布版本清单。
if args.check:
    different = [name for name, content in outputs.items()
                 if not (root / name).is_file() or (root / name).read_bytes() != content]
    if different:
        parser.error("与原件重建结果不同：" + "、".join(different))
else:
    with TemporaryDirectory(dir=root) as tmp:
        for name, content in outputs.items():
            (Path(tmp) / name).write_bytes(content)
        for name in outputs:
            (Path(tmp) / name).replace(root / name)
print(f"Natural Earth {version} · {len(inputs)} 个输入，{len(outputs)} 个文件" +
      ("校验通过" if args.check else "已生成，请重新运行 build-home-globe.py"))
