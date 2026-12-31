# EMIMAP

**Plan a multi-city trip, find a meeting time across time zones, and follow news from the countries on your route.** Run the map on your computer or host it yourself. Measuring distances and comparing time zones require no account or AI key.

[中文](README.md) · **[0.5.1 Preview 2](https://github.com/YuanYcc/EMIMAP/releases/tag/v0.5.1-preview.2)** · [Stable 0.5.0](https://github.com/YuanYcc/EMIMAP/releases/tag/v0.5.0) · [Preview source](https://github.com/YuanYcc/EMIMAP/releases/download/v0.5.1-preview.2/EMIMAP-0.5.1-preview.2-source.tar.gz) · [MIT license](LICENSE)

**Preview 2** updates the server. Windows, Android and JimiMaster still use the [Preview 1 clients and checksums](https://github.com/YuanYcc/EMIMAP/releases/tag/v0.5.1-preview.1). The server archive contains only the runtime.

[Pair a phone and a computer](docs/transfer.md) for two-way file transfers without an account. To read agent quotas locally, start [OrbitRun 1.6.0 Preview 2](https://github.com/YuanYcc/OrbitRun/releases/tag/orbitrun-v1.6.0-preview.2) on the same computer and [approve access in both apps](docs/orbitrun.md). Pairing starts in read-only mode.

[Windows x64](https://github.com/YuanYcc/EMIMAP/releases/download/v0.5.1-preview.1/EMIMAP-0.5.1-windows-x64.zip) · [Android 8+](https://github.com/YuanYcc/EMIMAP/releases/download/v0.5.1-preview.1/EMIMAP-0.5.1-android.apk) · [Server](https://github.com/YuanYcc/EMIMAP/releases/download/v0.5.1-preview.2/EMIMAP-0.5.1-preview.2-server-runtime.tar.gz) · [JimiMaster](https://github.com/YuanYcc/EMIMAP/releases/download/v0.5.1-preview.1/JimiMaster-0.5.1-win-x64.zip)

This APK uses the stable application ID and signing certificate. It upgrades 0.5.0 in place. Older dev.2 builds have separate storage. Export your data before installing.

![A six-stop loop across the Pacific with the stops and great-circle distances listed alongside the map](https://raw.githubusercontent.com/YuanYcc/EMIMAP/v0.5.0/docs/images/distance.png)

## World clocks and saved trips in the source build

Enter `Shanghai, Tokyo, New York, Shanghai` on the home page to plan a loop. Save up to 30 named trips in this browser per workspace, including stopovers and travel times. Clearing site data can remove them.

Choose three of 26 cities in **换算与排期** and compare local dates, UTC offsets and working hours. Open the meeting planner at the selected instant, or start a route in the same city order. **OrbitRun 额度** opens the paired quota and reset view.

![City search, route shortcuts and three live clocks on the home page](docs/images/atlas-home.png)

[World clocks and city search](docs/world-clocks.md) · [Local quota view](docs/orbitrun.md)

### Try the route optimizer

Choose **东亚环线** on the home page, then **优化行程顺序** in the **行程** panel. With Shanghai as the start and finish, the sample loop drops from 6,969.91 km to 5,952.87 km. Lock any required stops to their positions before applying a new order. Distances follow great-circle arcs.

[Route examples](docs/routes.md) · [Travel timeline and calendar export](docs/trip-timeline.md)

![An East Asia loop with the original stop numbers, proposed positions and distance savings](docs/images/route-optimizer.png)

Run this branch or connect to a site running it to use these features. The release downloads above are unchanged.

The interface is primarily in Chinese. Try Tokyo, London and New York in **地点分析** (location analysis).

- **Measure a route.** Add up to 12 stops, reorder them, close the loop or export GeoJSON. Distances follow great-circle arcs. Actual driving and flight distances vary.
- **Schedule a call.** Check the suggested time zones, compare working hours over seven days and export an ICS event. When a local time occurs twice at the end of daylight saving time, choose which occurrence to use.
- **Follow a region.** Select up to five countries in **国家简报** (country briefs). Filter by date and source, then save snapshots to **项目资料库** (project library) to compare changes later.

## Run it locally

Windows and Android suggest `https://agentmapqa.xyz` by default. You can enter your own HTTPS server instead. Neither client connects to the suggested site until you confirm. Android maps use the selected online service, whose version may differ from the client.

On Windows x64, extract the [desktop ZIP](https://github.com/YuanYcc/EMIMAP/releases/download/v0.5.1-preview.1/EMIMAP-0.5.1-windows-x64.zip) and run `EMIMAP.exe`. For the web app, download the [prebuilt server](https://github.com/YuanYcc/EMIMAP/releases/download/v0.5.1-preview.2/EMIMAP-0.5.1-preview.2-server-runtime.tar.gz), install Node.js 24 and run these commands from your download folder.

```sh
mkdir EMIMAP-preview-2 && cd EMIMAP-preview-2
tar -xzf ../EMIMAP-0.5.1-preview.2-server-runtime.tar.gz
node runtime/start.cjs
```

Open <http://127.0.0.1:3000>. A local database is created on first use. Check the [server SHA-256 manifest](https://github.com/YuanYcc/EMIMAP/releases/download/v0.5.1-preview.2/SHA256SUMS) before running the app. The Windows build is unsigned. If its embedded WebView fails, use your system browser.

Project notes and tasks live in the current browser. Export them before switching devices or domains. News updates, online searches and street tiles need network access. Optional AI requests can pass through the server you choose. See the [deployment guide in Chinese](https://github.com/YuanYcc/EMIMAP/blob/v0.5.0/deploy/README.md) before exposing a service.

## Build and contribute

Use Node.js 24 with the default branch below. The [preview tag](https://github.com/YuanYcc/EMIMAP/tree/v0.5.1-preview.2) contains the source for the server runtime.

```sh
git clone --branch main --depth 1 https://github.com/YuanYcc/EMIMAP.git
cd EMIMAP
npm install -g pnpm@12.21.0
pnpm install --frozen-lockfile
pnpm dev
```

Built with Next.js, TypeScript, MapLibre and PGlite or PostgreSQL. See the [engineering report](https://github.com/YuanYcc/EMIMAP/blob/v0.5.0/docs/engineering-0.5.md) for test conditions and limitations.

[Report a reproducible case](https://github.com/YuanYcc/EMIMAP/issues/new) with public place names, a date, your browser and the result you expected. Please leave out private locations and credentials. If EMIMAP helped you plan a trip or meeting, a GitHub star helps others discover it.
