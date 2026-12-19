# EMIMAP

**Plan a multi-city trip, find a meeting time across time zones, and follow news from the countries on your route.** Run the map on your computer or host it yourself. Measuring distances and comparing time zones require no account or AI key.

[中文](README.md) · [Download the 0.5 preview](https://github.com/YuanYcc/EMIMAP/releases/tag/v0.5.0-dev.2) · [MIT license](LICENSE)

![A six-stop loop across the Pacific with the stops and great-circle distances listed alongside the map](https://raw.githubusercontent.com/YuanYcc/EMIMAP/v0.5.0-dev.2/docs/images/distance.png)

The interface is primarily in Chinese. Try Tokyo, London and New York in **地点分析** (location analysis).

- **Measure a route.** Add up to 12 stops, reorder them, close the loop or export GeoJSON. Distances follow great-circle arcs. Actual driving and flight distances vary.
- **Schedule a call.** Check the suggested time zones, compare working hours over seven days and export an ICS event. When a local time occurs twice at the end of daylight saving time, choose which occurrence to use.
- **Follow a region.** Select up to five countries in **国家简报** (country briefs). Filter by date and source, then save snapshots to **项目资料库** (project library) to compare changes later.

## Run it locally

Windows and Android suggest `https://agentmapqa.xyz` by default. You can enter your own HTTPS server instead. Neither client connects to the suggested site until you confirm. Android maps use the selected online service, whose version may differ from the client.

On Windows x64, extract the [desktop ZIP](https://github.com/YuanYcc/EMIMAP/releases/download/v0.5.0-dev.2/EMIMAP-0.5.0-dev.2-windows-x64.zip) and run `EMIMAP.exe`. For the web app, download the [prebuilt server](https://github.com/YuanYcc/EMIMAP/releases/download/v0.5.0-dev.2/EMIMAP-0.5.0-dev.2-server.tar.gz), install Node.js 24 and run these commands from your download folder.

```sh
tar -xzf EMIMAP-0.5.0-dev.2-server.tar.gz
cd EMIMAP-0.5.0-dev.2-server
node runtime/start.cjs
```

Open <http://127.0.0.1:3000>. A local database is created on first use. Check the [SHA-256 manifest](https://github.com/YuanYcc/EMIMAP/releases/download/v0.5.0-dev.2/SHA256SUMS) before running the preview. The Windows build is unsigned. Android uses a development certificate. If its embedded WebView fails, use your system browser.

Project notes and tasks live in the current browser. Export them before switching devices or domains. News updates, online searches and street tiles need network access. Optional AI requests can pass through the server you choose. See the [deployment guide in Chinese](https://github.com/YuanYcc/EMIMAP/blob/v0.5.0-dev.2/deploy/README.md) before exposing a service.

## Build and contribute

The application on `main` is still at 0.4. For the preview described here, use Node.js 24 and the tagged source.

```sh
git clone --branch v0.5.0-dev.2 --depth 1 https://github.com/YuanYcc/EMIMAP.git
cd EMIMAP
npm install -g pnpm@12.21.0
pnpm install --frozen-lockfile
pnpm dev
```

Built with Next.js, TypeScript, MapLibre and PGlite or PostgreSQL. See the [engineering report](https://github.com/YuanYcc/EMIMAP/blob/v0.5.0-dev.2/docs/engineering-0.5.md) for test conditions and limitations.

[Report a reproducible case](https://github.com/YuanYcc/EMIMAP/issues/new) with public place names, a date, your browser and the result you expected. Please leave out private locations and credentials. If EMIMAP helped you plan a trip or meeting, a GitHub star helps others discover it.
