"""将 Natural Earth 1:50m 国家与湖泊数据转换为运行时底图。

用法：python apps/web/scripts/update-atlas.py countries.geojson lakes.geojson [populated_places.geojson]
原始数据来自 Natural Earth（公有领域）。
"""
import hashlib
import json
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[1] / "public/atlas"


def round_coordinates(coordinates):
    if isinstance(coordinates[0], (int, float)):
        return [round(coordinates[0], 3), round(coordinates[1], 3)]
    return [round_coordinates(child) for child in coordinates]


def country_info(props):
    code = props.get("ISO_A2_EH") or ""
    return {"code": code if len(code) == 2 else "", "label": props.get("NAME_ZH") or props.get("NAME_EN") or props.get("NAME")}


def load_features(source, name_field):
    features = json.loads(Path(source).read_text(encoding="utf-8"))["features"]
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


countries = load_features(sys.argv[1], "NAME")
lakes = load_features(sys.argv[2], "name")
for name, features in [("countries", countries), ("lakes", lakes)]:
    data = {"type": "FeatureCollection", "features": features}
    (root / f"{name}.geojson").write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")

svg = '''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 180">
<style>
:root{color-scheme:light dark}.land{fill:#c7dcd0;stroke:#6d9693}.lakes{fill:#dcecf3}
@media(prefers-color-scheme:dark){.land{fill:#253e44;stroke:#4a6c76}.lakes{fill:#101f2e}}
</style>
<g class="land" stroke-width=".22" stroke-linejoin="round" fill-rule="evenodd">
''' + "\n".join(paths(countries)) + '</g><g class="lakes" fill-rule="evenodd">\n' + "\n".join(paths(lakes)) + "</g></svg>\n"
(root / "world.svg").write_text(svg, encoding="utf-8")

if len(sys.argv) > 3:
    # Natural Earth 5.1.2 · 10m populated places. 1:10,000,000 是制图比例尺。
    inputs = [Path(file) for file in sys.argv[1:4]]
    regions = {f["properties"]["ADM0_A3"]: country_info(f["properties"])
               for f in json.loads(inputs[0].read_text(encoding="utf-8"))["features"]}
    regions_index = []
    for f in json.loads(inputs[0].read_text(encoding="utf-8"))["features"]:
        p = f["properties"]
        region = country_info(p)
        if not region["code"] or p["ADM0_A3"] in ("IOA", "ATC"):
            continue
        regions_index.append({**region, "english": p["NAME_EN"] or p["NAME"], "iso3": p["ADM0_A3"],
                              "lat": round(p["LABEL_Y"], 5), "lon": round(p["LABEL_X"], 5)})
    regions_index.sort(key=lambda entry: entry["code"])
    (root / "regions.json").write_text(json.dumps(regions_index, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    cities = []
    for f in json.loads(inputs[2].read_text(encoding="utf-8"))["features"]:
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
    (root / "cities.json").write_text(json.dumps(cities, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    manifest = {"source": "Natural Earth", "version": "5.1.2", "license": "Public domain",
                "sourceFiles": [{"name": f.name, "sha256": hashlib.sha256(f.read_bytes()).hexdigest()} for f in inputs],
                "counts": {"cities": len(cities), "countries": len(countries), "lakes": len(lakes)}}
    (root / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
