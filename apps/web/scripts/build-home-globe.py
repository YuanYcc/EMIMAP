"""将仓库的 Natural Earth 地图正射投影到工作台。无远程瓦片或手写边界。"""
import json
from math import cos, sin, radians, hypot, atan2, pi
from pathlib import Path

root = Path(__file__).resolve().parents[1] / "public/atlas"
R, X, Y = 296, 404, 350
origin = radians(31)


def point(lon, lat):
    lon, lat = radians(lon - 101), radians(lat)
    x = cos(lat)*sin(lon)
    y = cos(origin)*sin(lat)-sin(origin)*cos(lat)*cos(lon)
    z = sin(origin)*sin(lat)+cos(origin)*cos(lat)*cos(lon)
    return X+x*R, Y-y*R, z


def fmt(pt):
    return f"{pt[0]:.1f} {pt[1]:.1f}"


def ring(points):
    front = [p for p in (point(*p) for p in points) if p[2]>=0]
    if len(front)<3: return ""
    kept = [front[0]]
    for p in front[1:]:
        last = kept[-1]
        dist=hypot(p[0]-last[0],p[1]-last[1])
        if dist<0.72: continue
        if dist>11 and max(last[2],p[2])<.12:
            angle=atan2(last[1]-Y,last[0]-X)
            delta=(atan2(p[1]-Y,p[0]-X)-angle+pi)%(2*pi)-pi
            for i in range(1,25):
                a=angle+delta*i/25
                kept.append((X+R*cos(a),Y+R*sin(a),0))
        kept.append(p)
    return "M"+" ".join(fmt(v) for v in kept)+"Z" if len(kept)>2 else ""


def lines(pts):
    text=""
    visible=False
    for x,y,z in (point(*p) for p in pts):
        if z>=0: text+=(" " if visible else "M")+fmt((x,y))
        visible=z>=0
    return text


def shapes(name):
    for feature in json.loads((root/(name+".geojson")).read_text())["features"]:
        geo=feature["geometry"]
        for poly in (geo["coordinates"] if geo["type"]=="MultiPolygon" else [geo["coordinates"]]):
            d="".join(ring(r) for r in poly)
            if d: yield f'<path d="{d}"/>'


out=['''<svg viewBox="0 0 812 414" xmlns="http://www.w3.org/2000/svg">
<defs>
<radialGradient id="o" cx=".58" cy=".14" r=".8">
<stop stop-color="#1567ae"/><stop offset=".52" stop-color="#0a407a"/><stop offset="1" stop-color="#072346"/>
</radialGradient>
<radialGradient id="halo"><stop offset=".76" stop-color="#0797fc" stop-opacity=".5"/><stop offset="1" stop-color="#14b9ff" stop-opacity="0"/></radialGradient>
<radialGradient id="limb"><stop offset=".8" stop-color="#0766f0" stop-opacity="0"/><stop offset=".977" stop-color="#3baff8" stop-opacity=".2"/><stop offset="1" stop-color="#94eaff" stop-opacity=".67"/></radialGradient>
<linearGradient id="land" x1=".1" y1=".65" x2=".72" y2="0"><stop stop-color="#0e4e94"/><stop offset="1" stop-color="#299feb"/></linearGradient>
<pattern id="halftone" width="4.5" height="4.5" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".94" fill="#b3edff" opacity=".62"/></pattern>
<g id="continents" fill-rule="evenodd">''',*shapes("countries"),'''</g>
<filter id="light" x="-120%" y="-120%" width="340%" height="340%"><feGaussianBlur stdDeviation="5"/></filter>
</defs>
<circle cx="404" cy="350" r="370" fill="url(#halo)"/>
<circle cx="404" cy="350" r="296" fill="url(#o)"/>
<use href="#continents" stroke="#8bceff" stroke-opacity=".48" stroke-width=".65" fill="#2579bc" stroke-linejoin="round"/>
<use href="#continents" fill="url(#halftone)"/>
<g fill="#104b86" fill-rule="evenodd">''', *shapes("lakes"), '''</g>
<g stroke="#9fdafb" stroke-opacity=".29" stroke-width=".65" fill="none">''']
for lat in range(-75,90,15):
    out.append('<path d="'+lines([(deg,lat) for deg in range(-180,182,2)])+'"/>')
for lon in range(-180,180,15):
    out.append('<path d="'+lines([(lon,deg) for deg in range(-90,92,2)])+'"/>')
out+=['</g>','<circle cx="404" cy="350" r="296" fill="url(#limb)" stroke="#85e1ff" stroke-width="1.3"/>']
for r in (309,334):
    out.append(f'<circle cx="{X}" cy="{Y}" r="{r}" fill="none" stroke="#72bfea" stroke-width=".7" opacity=".36" stroke-dasharray="2 9"/>')
for i in range(180,360,5):
    a=radians(i)
    a1=fmt((X+315*cos(a),Y+315*sin(a)))
    a2=fmt((X+(323 if i%15==0 else 319)*cos(a),Y+(323 if i%15==0 else 319)*sin(a)))
    out.append(f'<path d="M{a1} L{a2}" stroke="#8bd2fb" stroke-width="1" opacity=".45"/>')
cities=[(121.4737,31.2304),(139.6503,35.6762),(-.1276,51.5072),(8.6821,50.1109),(77.209,28.614),
        (103.82,1.3521),(55.2708,25.2048),(126.978,37.5665),(116.4074,39.9042),(31.236,30.044),(37.617,55.75)]
pts=[point(lon,lat) for lon,lat in cities]
for i,j,height in [(0,2,218),(1,6,206),(4,10,105),(3,8,120),(6,9,47),(4,0,74),(5,1,146)]:
    u,v=pts[i],pts[j]
    out.append(f'<path d="M{fmt(u)} Q{fmt(((u[0]+v[0])/2,min(u[1],v[1])-height))} {fmt(v)}" fill="none" stroke="#8ffbff" stroke-width="{1.35 if i==0 else .85}" opacity="{.98 if i==0 else .64}"/>')
for k,(x,y,_) in enumerate(pts):
    out.append(f'<g transform="translate({x:.1f} {y:.1f})"><circle r="10" fill="#5feaff" filter="url(#light)"/><circle r="8" fill="none" stroke="#8fefff" opacity=".58"/><circle r="3.8" fill="#fff" stroke="#42daff" stroke-width="1.5"/></g>')
    if k in (0,1,2,4):print(k,round(x/8.12,2),round(y/4.14,2))
out.append('</svg>')
(root/"workbench.svg").write_text("\n".join(out)+"\n",encoding="utf-8")
