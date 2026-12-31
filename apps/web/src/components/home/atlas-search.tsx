"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Globe2, MapPin, Route, Search } from "lucide-react";
import {
  atlasHits,
  MAX_CITY_INPUT,
  type CityName,
} from "@/lib/home/atlas-search";

const icons = { route: Route, brief: Globe2, city: MapPin };
export function AtlasSearch({ cities }: { cities: CityName[] }) {
  const [query, change] = useState("");
  const [open, show] = useState(false);
  const [index, select] = useState(-1);
  const [error, warn] = useState("");
  const router = useRouter();
  const hits = atlasHits(query, cities);
  const visible = open && hits.length > 0;
  function visit(href: string) {
    show(false);
    router.push(href);
  }
  return (
    <form
      action="/map"
      role="search"
      className="home-search"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) {
          show(false);
          select(-1);
        }
      }}
      onSubmit={(e) => {
        const hit = (visible && hits[index]) || hits.find((h) => h.exact);
        if (hit) {
          e.preventDefault();
          visit(hit.href);
        } else if (query.length > 120) {
          e.preventDefault();
          warn("普通搜索限 120 字。多站路线请核对城市名称，最多 12 站。");
        }
      }}
    >
      <Search size={18} />
      <input
        name="q"
        role="combobox"
        autoComplete="off"
        aria-autocomplete="list"
        aria-label="输入国家、城市或经纬度"
        placeholder="搜地点，或输入上海、东京"
        maxLength={MAX_CITY_INPUT}
        aria-invalid={!!error}
        aria-describedby={error ? "home-search-error" : undefined}
        aria-expanded={visible}
        aria-controls={visible ? "home-matches" : undefined}
        aria-activedescendant={
          visible && hits[index] ? "home-hit-" + index : undefined
        }
        onChange={(e) => {
          warn("");
          change(e.target.value);
          show(true);
          select(-1);
        }}
        onFocus={() => show(true)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Escape" && visible) {
            e.preventDefault();
            show(false);
            select(-1);
          }
          if (!hits.length || !["ArrowDown", "ArrowUp"].includes(e.key)) return;
          e.preventDefault();
          show(true);
          select(
            e.key === "ArrowDown"
              ? (index + 1) % hits.length
              : index < 1
                ? hits.length - 1
                : index - 1,
          );
        }}
      />
      <button>
        打开地图 <ArrowRight size={16} />
      </button>
      {error && (
        <p id="home-search-error" role="alert">
          {error}
        </p>
      )}
      {visible && (
        <ul role="listbox" id="home-matches" aria-label="地图建议">
          {hits.map((hit, i) => {
            const Icon = icons[hit.kind];
            return (
              <li
                id={"home-hit-" + i}
                role="option"
                key={hit.href}
                aria-selected={index === i}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => visit(hit.href)}
              >
                <Icon size={16} />
                <span>{hit.title}</span>
                <small>{hit.detail}</small>
              </li>
            );
          })}
        </ul>
      )}
    </form>
  );
}
