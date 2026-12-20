# 静态部署

Seekscape 可托管为纯静态网站，不需要地图密钥或应用后端。默认构建路径为域名根目录。

```sh
npm ci
npm test
npm run licenses:check
npm run build
npm run verify:dist
```

首次运行浏览器检查前执行 `npx playwright install chromium webkit`。构建后用 `npm run check:compat` 验证西湖十景在手机和桌面上的布局，覆盖旧内核特性缺失、地图宽度和底部面板。测试只读取本地产物，外部地图瓦片可用性需另外验证。子目录构建加 `-- --base /seekscape/`。

生产地图使用本地 Blob Worker。若站点或网关设置了内容安全策略，请在已有策略中允许同源 Worker 和 Blob Worker，例如 `worker-src 'self' blob:`。页面脚本无需启用 `unsafe-eval` 或 Blob 脚本。根路径构建可用 `node scripts/measure-map-assets.mjs dist --ephemeral --check` 检查临时会话的下载与缓存。

上传整个 `dist/`，包括 `data/`、gzip 文件和 `THIRD-PARTY-NOTICES.txt`。不要上传源码目录、原始数据缓存、`.local/` 或抓取日志。公开 GitHub 仓库与部署网站是独立操作，当前 CI 仅验证，不会自动部署。

重复构建时，Vite 可以复用本机 `.cache/seekscape-build/catalog.bin` 中的城市分片和检索索引。缓存仅保留一版，用数据版本、生成与校验规则、已发布 ID 基线和运行时版本校验。缓存缺失或损坏时自动重建。用 `SEEKSCAPE_BUILD_CACHE=0 npm run build` 可完全跳过缓存读写。测试仍会直接构造目录，发布前仍需校验完整产物。

## 托管配置

- 使用 HTTPS，使浏览器定位在正式域名可用。
- 带内容哈希的 `/assets/` 适合长期缓存；HTML 和固定名称的 `/data/` 文件应重新验证缓存。
- `/data/` 下缺失的文件应返回 404，避免返回 HTML。保留 `.json` 回退供不支持解压的浏览器使用。
- 应用显式请求 `.json.gz` 并识别 gzip 数据；若主机通过 `Content-Encoding: gzip` 解码，应返回正确的 JSON 字节。不要对压缩文件重复压缩或错误添加编码头。
- 保留来源、许可、完整 OSM 派生库下载和地图署名；外链内容与地图服务仍需要网络。

通用 Nginx 示例在 [ops/nginx.example.conf](../ops/nginx.example.conf)，需要自行填写域名、站点路径和 TLS 配置。它不包含证书申请和服务器初始化。

构建生产站时在构建和校验两个步骤都设置 `SEEKSCAPE_PUBLIC_ORIGIN` 为正式站点的 HTTPS 源地址（仅协议、域名和可选端口），即可生成专题规范链接、分享图片地址、robots.txt 和 sitemap.xml。子路径发布可使用 `npm run build -- --base=/seekscape/`，随后执行 `SEEKSCAPE_BASE=/seekscape/ npm run verify:dist` 检查生成的资源和专题链接。

## 本机私人部署

`npm run deploy` 是本机部署入口，只有存在 `.local/deployment/deploy.sh` 时才执行。原项目的服务器脚本、地址、账号和运维说明保存在被 Git 忽略的 `.local/deployment/`，不随开源仓库分发。新克隆的仓库运行该命令会提示按照本页配置托管。

本机工具在发布前执行测试和构建，检查发布包与线上健康标记，并保留上一版用于恢复。更新本地分片格式时，托管端应保留旧版目录原始字节以及上一版的带哈希脚本，以便已打开的标签页继续加载。私人部署配置保存在本机。
