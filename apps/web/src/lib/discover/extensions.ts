import type { CuratedResourceSeed } from "./catalog";

// Public entry points only. Versions and licensing for each actual package
// must be checked with the distributor, independently of documentation access.
type Guide = [
  id: string,
  name: string,
  url: string,
  description: string,
  aliases: string[],
];
const guides: Guide[] = [
  [
    "docker",
    "Docker 文档",
    "https://docs.docker.com/",
    "在本机运行容器，编写 Dockerfile，使用 Compose 部署多个服务。",
    ["docker", "dockerfile", "compose", "容器部署", "镜像构建"],
  ],
  [
    "kubernetes",
    "Kubernetes 文档",
    "https://kubernetes.io/docs/home/",
    "查询集群概念、工作负载、网络和 kubectl 操作。",
    ["kubernetes", "k8s", "kubectl", "容器编排"],
  ],
  [
    "git",
    "Git 文档与 Pro Git",
    "https://git-scm.com/doc",
    "按命令检索参数，结合 Pro Git 学习版本控制、分支和协作。",
    ["git", "pro git", "版本控制", "分支管理"],
  ],
  [
    "github",
    "GitHub Docs",
    "https://docs.github.com/",
    "查找仓库、Pull Request、Actions、Pages 和 API 的使用说明。",
    ["github", "github actions", "github pages", "工作流"],
  ],
  [
    "typescript",
    "TypeScript 手册",
    "https://www.typescriptlang.org/docs/",
    "学习静态类型、泛型、模块和 tsconfig 编译选项。",
    ["typescript", "tsconfig", "tsc", "类型系统"],
  ],
  [
    "node",
    "Node.js API 文档",
    "https://nodejs.org/docs/latest/api/",
    "按模块查阅文件、网络、进程和测试 API。可切换到相应的 Node.js 版本。",
    ["node.js", "nodejs", "node", "服务端脚本"],
  ],
  [
    "npm",
    "npm 文档",
    "https://docs.npmjs.com/",
    "查询包管理、工作区、命令行和发布流程。",
    ["npm", "package.json", "包管理"],
  ],
  [
    "pnpm",
    "pnpm 文档",
    "https://pnpm.io/",
    "查询依赖管理、工作区、锁文件和命令行选项。",
    ["pnpm", "monorepo", "锁文件"],
  ],
  [
    "react",
    "React 学习指南",
    "https://react.dev/learn",
    "通过组件与交互示例学习状态、事件和副作用。",
    ["react", "reactjs", "hooks", "前端组件"],
  ],
  [
    "nextjs",
    "Next.js 文档",
    "https://nextjs.org/docs",
    "按路由模式和框架版本查询渲染、缓存与部署方式。",
    ["next.js", "nextjs", "app router", "服务端渲染"],
  ],
  [
    "playwright",
    "Playwright 测试文档",
    "https://playwright.dev/docs/intro",
    "学习浏览器自动化、定位器、断言及多浏览器项目配置。",
    ["playwright", "自动化测试", "浏览器测试", "端到端测试"],
  ],
  [
    "electron",
    "Electron 文档",
    "https://www.electronjs.org/docs/latest/",
    "查询桌面应用进程模型、上下文隔离、窗口和打包。",
    ["electron", "桌面应用", "桌面框架"],
  ],
  [
    "postgresql",
    "PostgreSQL 文档",
    "https://www.postgresql.org/docs/",
    "按服务器大版本查看 SQL、索引、备份和迁移说明。",
    ["postgresql", "postgres", "psql", "关系数据库"],
  ],
  [
    "sqlite",
    "SQLite 文档",
    "https://www.sqlite.org/docs.html",
    "查找嵌入式数据库的文件格式、事务和 SQL 接口。",
    ["sqlite", "sqlite3", "嵌入式数据库"],
  ],
  [
    "python",
    "Python 3 文档",
    "https://docs.python.org/3/",
    "查阅语言规范、教程和标准库，核对所用解释器的版本。",
    ["python", "python3", "标准库"],
  ],
  [
    "go",
    "Go 文档",
    "https://go.dev/doc/",
    "学习模块、工具链、并发模型和 Go 语言规范。",
    ["go", "golang", "go语言", "协程"],
  ],
  [
    "dotnet",
    ".NET 文档",
    "https://learn.microsoft.com/dotnet/",
    "查阅 .NET SDK、运行时、C# 和桌面应用开发指南。",
    [".net", "dotnet", "c#", "winforms", "wpf"],
  ],
  [
    "android",
    "Android 开发者文档",
    "https://developer.android.com/develop",
    "查询 SDK、界面无障碍、系统权限、文件与应用适配说明。",
    ["android", "android sdk", "安卓开发", "应用权限"],
  ],
  [
    "geojson",
    "GeoJSON 格式规范 · RFC 7946",
    "https://www.rfc-editor.org/rfc/rfc7946",
    "查询经纬度顺序、要素集合、坐标系统和跨反经线处理约定。",
    ["geojson", "rfc7946", "rfc 7946", "地理数据格式"],
  ],
  [
    "icalendar",
    "iCalendar 格式规范 · RFC 5545",
    "https://www.rfc-editor.org/rfc/rfc5545",
    "查看 .ics 文件中的全天事件、时区、时间字段、转义和折行规则。",
    ["icalendar", "ics", "rfc5545", "rfc 5545", "日历格式"],
  ],
  [
    "gdal",
    "GDAL 文档",
    "https://gdal.org/en/stable/",
    "查询栅格和矢量数据转换、坐标变换和格式驱动。",
    ["gdal", "ogr", "ogr2ogr", "坐标转换", "地理数据转换"],
  ],
  [
    "ollama",
    "Ollama 文档",
    "https://docs.ollama.com/",
    "查阅本地模型管理、命令行和 API。模型权重各有许可要求。",
    ["ollama", "本地模型", "本地推理", "模型管理"],
  ],
];

const projects: [Guide, string[], string][] = [
  [
    [
      "maplibre-repo",
      "maplibre/maplibre-gl-js",
      "https://github.com/maplibre/maplibre-gl-js",
      "查看 MapLibre GL JS 源码、版本记录、示例和许可证文件。",
      ["maplibre", "maplibre-gl", "地图引擎", "矢量瓦片"],
    ],
    ["Web"],
    "BSD-3-Clause",
  ],
  [
    [
      "leaflet",
      "Leaflet",
      "https://leafletjs.com/",
      "面向浏览器和移动设备的交互地图。提供图块图层、标记和 GeoJSON 等示例。",
      ["leaflet", "地图引擎", "交互地图", "移动地图"],
    ],
    ["Web"],
    "BSD-2-Clause",
  ],
  [
    [
      "openlayers",
      "OpenLayers",
      "https://openlayers.org/",
      "浏览器端地图组件，支持投影、矢量数据和多种空间数据源。",
      ["openlayers", "地图引擎", "投影", "空间数据"],
    ],
    ["Web"],
    "BSD-2-Clause",
  ],
  [
    [
      "qgis",
      "QGIS",
      "https://qgis.org/",
      "桌面 GIS，可编辑矢量图层、进行空间分析和制作专题地图。",
      ["qgis", "桌面地图", "空间分析", "地理信息系统"],
    ],
    ["Windows", "macOS", "Linux"],
    "GPL，具体版本见源码",
  ],
];

function guide(
  [id, name, url, summary, keywords]: Guide,
  platforms = ["Web"],
  license?: string,
): CuratedResourceSeed {
  const domain = new URL(url).hostname.replace(/^www\./, "");
  return {
    id: "res-reference-" + id,
    name,
    url,
    domain,
    summary,
    keywords,
    platforms,
    category: license ? "open_source" : "docs",
    sourceSite: domain,
    isOfficial: true,
    versionOrUpdatedAt: license ? "版本见项目发布页" : "按实际版本查阅",
    licenseOrPricing: license ?? "公开文档 · 使用条款见原站",
    credibilityBasis:
      domain === "github.com"
        ? "按目录中的组织名和完整仓库地址匹配。"
        : "与内置目录中的项目或标准发布方地址一致。",
    cautionNotes: license
      ? "安装前核对版本、维护记录和实际使用的许可证。"
      : "查阅文档不代表获取相关软件、服务或数据的使用授权。",
    tags: keywords.slice(0, 4),
  };
}
export const ADDITIONAL_RESOURCES = [
  ...guides.map((item) => guide(item)),
  ...projects.map(([item, platforms, license]) =>
    guide(item, platforms, license),
  ),
];
