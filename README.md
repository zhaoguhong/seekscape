# Seekscape · 寻境

寻境是一张开源旅行地图，覆盖中国 34 个省级行政区和部分世界名胜。可以沿着西湖找十景，在一座城里挑几家博物馆，也可以把沿途想去的地方排成一份清单。电脑和手机都能用，支持中英文切换，无需注册。

[打开地图](https://seekscape.zhaoguhong.com/) · [西湖十景](https://seekscape.zhaoguhong.com/?theme=west-lake-ten) · [五岳](https://seekscape.zhaoguhong.com/?theme=five-peaks) · [世界经典地标](https://seekscape.zhaoguhong.com/?theme=world-icons) · [世界大瀑布](https://seekscape.zhaoguhong.com/?theme=world-waterfalls)

![桌面版西湖十景主题地图，左侧是十景名录，右侧标出各景在杭州西湖的位置](docs/screenshots/west-lake-desktop.jpg)

<details>
<summary>查看手机界面</summary>

<img src="docs/screenshots/west-lake-mobile.jpg" alt="手机版西湖十景，上方是可缩放的地图，下方可展开主题介绍和地点列表" width="320" />

</details>

截图底图由 [OpenFreeMap](https://openfreemap.org/) 提供，© [OpenMapTiles](https://openmaptiles.org/)，地图数据 © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)。

## 从哪里开始

- **主题地图**　按兴趣或地区浏览 176 个主题，其中 13 个介绍世界名胜。点地名或地图标记，就能读到介绍。
- **自由探索**　试试搜「苏州博物馆西馆」或「杭州西湖」，也支持英文、别名和拼音。选定城市后先看最多八个去处，或点「看我附近」，允许单次定位后从直线 10 公里内的地点挑选。
- **想去**　收藏地点、调整顺序、写备注、标记去过的地方。清单可以只读分享、打印，或导出为 GPX、KML 和 GeoJSON。

当前快照有 **200,192 条地点记录**。国内 200,134 条，覆盖全部 34 个省级行政区，包括香港、澳门、台湾。另有 58 处海外名胜，分布在 29 个国家。世界主题还收录了 8 个已有的中国地点。

默认的「旅行地点」展示 **71,002 条**，包括景区、公园、博物馆等。想找普通山头、亭子或步道分段，可以切到「全部细节」。[查看数据来源和覆盖范围](docs/data.md)

## 本地运行

使用 **Node.js 24.x**（至少 24.5）和 npm。项目是纯前端静态网站，无需后端或地图密钥。

```sh
git clone https://github.com/zhaoguhong/seekscape.git
cd seekscape
# 使用 nvm 时可先运行 nvm use
npm ci
npm run dev
```

打开终端显示的地址，默认是 `http://localhost:5173/`。首次启动会在本地解压仓库中的数据快照并生成索引。安装依赖后，还原数据、测试和构建都可离线完成，无需 Python 或额外的解压工具。

底图需要联网。底图加载失败时，已加载的地点仍可搜索、查看和收藏。定位需要 HTTPS 或 localhost。

## 构建与验证

```sh
npm run build
npm run verify:dist
npm run preview
```

将 `dist/` 部署到静态主机即可。默认使用域名根目录，子路径部署和站点地图配置见[部署说明](docs/deployment.md)。开发和预览服务默认只在本机监听。

提交前请按[贡献指南](CONTRIBUTING.md#开发与验证)检查依赖、代码、数据和浏览器兼容性。[公开提交清单](docs/open-source-checklist.md) · [项目审查与实测](docs/review-2026-12-12.md)

## 技术与目录

项目使用 React、TypeScript、Vite、Tailwind CSS 和 MapLibre GL JS，底图由 OpenFreeMap 提供。首屏加载基础目录，全国数据由 Web Worker 分批处理，省级详情按需加载，生产环境使用 IndexedDB 缓存目录。

| 路径 | 用途 |
| --- | --- |
| `src/` | 界面、地图、搜索、双语与本地收藏 |
| `data-snapshot/` | 提交到 Git 的压缩快照和校验清单。`static/` 保存可直接阅读的来源、许可、元数据和审核摘要 |
| `public/data/` | 离线还原的网站数据目录，整体由 Git 忽略 |
| `scripts/` | 数据导入、来源记录、校验和依赖许可生成 |
| `data-records/` | 来源配置、清洗规则与本地文件索引 |
| `docs/` | 开发、数据、隐私、部署与发布说明 |
| `ops/nginx.example.conf` | 通用静态托管示例 |

数据更新通过显式的 `npm run data:*` 命令执行。[开发说明](docs/development.md) · [数据更新流程](docs/data.md)

## 数据与使用边界

景区 A 级评级附有出处和日期，只对应获评景区。来源置信度单独记录。地图坐标标示地点的大致位置，实际入口可能在别处。部分步道只收录了一段，出行前请核实路线、通行情况和交通信息。

收藏、足迹、备注和语言偏好保存在当前浏览器。换设备或清除网站数据前，请在「整理清单与备份」里导出 JSON。**备份、地图文件和打印简报会包含备注**，分享链接只有在勾选后才会包含备注。拿到完整链接的人都能读取其中的内容。[隐私与定位说明](docs/privacy.md)

## 授权

项目原创代码与文档采用 [MIT License](LICENSE)，允许商业使用、修改和再分发，须保留版权及许可声明。[MIT 原文](https://opensource.org/license/mit)

**地点数据、底图和依赖各自沿用原许可。** OpenStreetMap 派生数据库采用 ODbL 1.0，维基导游摘录采用 CC BY-SA 4.0。5A 名录由 Lore Routes 按 CC BY-SA 4.0 发布，寻境已用 Wikidata（CC0）核实并更新其中 5 个景区的代表坐标。其余 72 条沿用上游标注的 OpenStreetMap 坐标，再分发条件仍待核实。[数据署名与许可](NOTICE.md) · [坐标核对记录](scripts/data/5a-coordinate-review.json) · [运行依赖声明](public/THIRD-PARTY-NOTICES.txt)

欢迎提交问题、数据纠错和 Pull Request，提交前请阅读[贡献说明](CONTRIBUTING.md)。安全问题请按[安全政策](SECURITY.md)报告。
