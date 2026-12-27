# 参与 EMIMAP

请用 Node.js 24 和根目录 package.json 指定的 pnpm 版本。修改依赖时同步提交 pnpm-lock.yaml，说明升级原因与兼容范围。不要提交本地数据库、环境变量文件或签名材料。

从仓库根目录检查改动。

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
pnpm test:desktop
EMIMAP_STANDALONE=1 pnpm build
```

涉及配对时，请按 [OrbitRun 联调说明](../docs/orbitrun.md) 使用本机临时数据验证。反馈问题时附上客户端和服务端各自的版本号。
