# 公开提交与发布检查

## 哪些文件随仓库发布

以下清单针对源码仓库。从官网部署或备份数据采集历史时，使用的文件范围不同。

| 用途 | 随 Git 提交 | 留在本机 |
| --- | --- | --- |
| 网站 | `src/`、`index.html`、`public/share-mark.png`、`public/favicon.svg`、`public/THIRD-PARTY-NOTICES.txt` | `dist/`、`node_modules/`、`coverage/`、`*.tsbuildinfo` |
| 地点数据 | `data-snapshot/` 中全部 14 个 `.json.zst` 、`published-ids.txt.zst` 和 `manifest.json`，以及 `data-snapshot/static/` 中的来源与许可文本、`metadata.json`、`data-audit.json`、`expansion-audit.json` | 整个 `public/data/`（含还原出的 JSON、gzip 和来源说明），以及 `.cache/` 中的原始下载、查询结果和中间快照 |
| 导入与溯源 | `scripts/`（含编辑数据和导入脚本）、`data-records/{README.md,sources.json,pipeline.json,inventory.json}` | `data-records/history/`、`data-records/logs/`、Python 虚拟环境和缓存 |
| 开发与协作 | `package.json`、`package-lock.json`、`.nvmrc`、TypeScript 与 Vite 配置、`.github/`、`.gitignore`、`.gitattributes` | 环境凭据、私钥、个人 npm 配置和系统文件 |
| 文档与部署 | README、LICENSE、NOTICE.md、贡献与安全说明、AGENTS.md、`docs/`（含两张西湖十景截图）、`ops/nginx.example.conf` | `.local/` 中的私人部署脚本、服务器配置、旧截图和本地发布包，部署锁、个人备份、恢复原文、GPX、KML 和 GeoJSON 清单导出 |

完整排除规则见 [.gitignore](../.gitignore)。首次克隆执行 `npm ci`、`npm run dev` 即可启动。查看可读的地点 JSON 可以单独运行 `npm run data:restore`。完整 OSM 派生库在源码快照和构建后的 `/data/osm-places.json.gz` 都可取得。[数据快照与校验](data.md#源码中的压缩快照)

## 推送前检查

在项目根目录核对分支、尚未推送的提交和本次暂存内容。最后一条命令列出已经被 Git 跟踪、却符合忽略规则的文件，正常应无输出。

```sh
git status -sb
git log --oneline @{upstream}..HEAD
git diff --cached --stat
git diff --cached --check
git ls-files -ci --exclude-per-directory=.gitignore
```

- 用 `git var GIT_AUTHOR_IDENT` 核对署名和邮箱。若希望隐藏个人邮箱，可在仓库中使用 GitHub 账户提供的 noreply 地址。修改配置只影响之后的提交。
- 检查新增截图、日志样例和数据来源网址，去掉私人备注、定位信息、绝对路径和凭据。压缩快照要解压后检查。忽略规则不能清除已有提交里的文件。
- 按[贡献指南](../CONTRIBUTING.md#开发与验证)验证依赖、测试和构建。不要把个人文件放入 `public/`，构建工具会将其复制到网站目录。
- 推送后检查 [GitHub Actions](https://github.com/zhaoguhong/seekscape/actions) 的结果。CI 只验证代码和构建，正式网站另行[部署](deployment.md)。

## 许可与安全

- **跟进 5A 坐标的再分发条件。** 上游名录有 77 条坐标标注来自 OpenStreetMap。逐条核对后，5 条已改用同一景区的 Wikidata 坐标。其余 72 条保留原坐标、署名与待核原因。后续可核实上游提取方法，或在找到适合的替代坐标后按原地点 ID 更新。[坐标核对记录](../scripts/data/5a-coordinate-review.json) · [上游来源](https://github.com/tuansuwu/china-5a-scenic-areas#sources) · [数据署名与许可](../NOTICE.md)
- **确认原创部分署名。** LICENSE 当前署名为 `Seekscape contributors`。第三方数据按来源逐项署名，网站同时提供运行依赖的许可。
- **报告安全问题**时遵循 [SECURITY.md](../SECURITY.md)。如果仓库未开启私密报告，请勿在公开 Issue 中披露漏洞细节。

## 首次发布验证记录（2026-11-20）

2026-11-20 的验证使用 Node.js 24.18.0。从首次提交候选文件离线还原，对照优化前的文件逐项校验 SHA-256。覆盖全部 200,132 个地点、34 个地区和 1,727 个构建数据文件。网站继续同时提供 JSON 和 gzip，完整数据下载、地点 ID 及原有分享地址均保留。

首次发布候选源码共 187 个文件，约 14.5 MiB，ZIP 约 11.9 MiB。101 项测试、31 个运行依赖许可检查和生产产物校验通过。Gitleaks 扫描了候选源码及 13 个压缩快照的解压内容。另行检查了本机路径、私人部署 IP、含凭据的 URL 和截图元数据，均未检出待移除的敏感信息。
