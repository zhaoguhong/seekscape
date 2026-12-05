# Seekscape · 寻境

寻境是一张发现中国旅行目的地和世界名胜的开源地图。打开「西湖十景」，可以沿着湖岸找苏堤春晓和断桥残雪。切到「五岳」，就能看五座山各在哪里。也可以直接搜一座城，把想去的地方存进自己的旅行清单。

[在线体验](https://seekscape.zhaoguhong.com/) · [数据与来源](docs/data.md) · [部署说明](docs/deployment.md) · [参与贡献](CONTRIBUTING.md)

![桌面版西湖十景主题地图，左侧是十景名录，右侧标出各景在杭州西湖的位置](docs/screenshots/west-lake-desktop.jpg)

<details>
<summary>查看手机界面</summary>

<img src="docs/screenshots/west-lake-mobile.jpg" alt="手机版西湖十景，上方是可缩放的地图，下方可展开主题介绍和地点列表" width="320" />

</details>

截图底图由 [OpenFreeMap](https://openfreemap.org/) 提供，© [OpenMapTiles](https://openmaptiles.org/)，地图数据 © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)。

## 可以怎么玩

- **按主题逛。** 从 176 个主题里选一组，点地图上的标记或列表里的地名就能读简介。主题可按兴趣和地区筛选，界面与主题简介支持中英文切换。[西湖十景](https://seekscape.zhaoguhong.com/?theme=west-lake-ten) · [五岳](https://seekscape.zhaoguhong.com/?theme=five-peaks)
- **找世界名胜。** 首页点「世界名胜」，可以沿 13 个主题找地标、金字塔、博物馆、歌剧院、瀑布和名山。搜索「巴黎铁塔」或「伊瓜苏」可直接打开地点并加入想去清单。[世界经典地标](https://seekscape.zhaoguhong.com/?theme=world-icons) · [世界大瀑布](https://seekscape.zhaoguhong.com/?theme=world-waterfalls)
- **找一座城里的去处。** 直接搜「苏州博物馆」，也可以先选苏州，先看最多八个当地去处，再按兴趣挑选，或展开全部旅行地点。支持中文、英文、别名和拼音。
- **看看附近。** 点「看我附近」并允许单次定位后，可按散步看景、逛展馆或看古迹挑选直线 10 公里内的去处，也能展开附近全部地点。
- **存下想去的地方。** 把地点加入清单、调整顺序、查看直线距离，或单独标记去过的地方。清单可以只读分享、打印、导出为 GPX、KML 和 GeoJSON，换设备时可用 JSON 备份迁移。

当前快照收录 **200,192 条地点记录**。其中 200,134 条覆盖中国全部 34 个省级行政区，包括香港、澳门、台湾，另外 58 条海外名胜分布在 29 个国家。全球主题也复用 8 个已有中国地点。共有 71,002 条进入默认的「旅行地点」。这个视图优先展示景区、公园和有游览介绍的地点。切到「全部细节」还能看到普通山头、亭子和步道分段。[数据与来源](docs/data.md)

## 快速开始

项目是纯前端静态网站，无需账号、后端或地图密钥。在项目根目录使用 **Node.js 24.x**（至少 24.5）与 npm。安装了 nvm 可先运行 `nvm use`。

```sh
npm ci
npm run dev
```

打开终端提示的本地地址，默认是 `http://localhost:5173/`。首次启动会用 Node.js 在本地解压数据并生成地图索引，测试和构建也会自动检查所需文件。此步骤可以离线完成，无需安装 Python 或命令行解压工具。

```sh
npm test
npm run licenses:check
npm run build
npm run verify:dist
npm run preview
```

构建产物在 `dist/`，可部署为静态网站，默认使用域名根目录。底图需要网络；底图加载失败时，已加载的地点数据仍可用于搜索、详情和收藏。定位需要 HTTPS 或 localhost。详见[部署说明](docs/deployment.md)。

## 技术与目录

React、TypeScript、Vite、Tailwind CSS、MapLibre GL JS；底图使用 OpenFreeMap。首屏加载基础目录，全国数据由 Web Worker 分批处理，省级详情按需加载，生产环境使用 IndexedDB 缓存目录。

| 路径 | 用途 |
| --- | --- |
| `src/` | 界面、地图、搜索、双语与本地收藏 |
| `data-snapshot/` | 提交到 Git 的压缩快照和校验清单。`static/` 保存可直接阅读的来源、许可、元数据和审核摘要 |
| `public/data/` | 离线还原的网站数据目录，整体由 Git 忽略 |
| `scripts/` | 数据导入、来源记录、校验和依赖许可生成 |
| `data-records/` | 来源配置、清洗规则与本地文件索引 |
| `docs/` | 开发、数据、隐私、部署与发布说明 |
| `ops/nginx.example.conf` | 通用静态托管示例 |

数据更新通过显式的 `npm run data:*` 命令执行。开发、测试和构建都可直接使用仓库里的快照。提交文件的范围和本地验证结果见[首次发布清单](docs/open-source-checklist.md)。[开发说明](docs/development.md) · [数据更新流程](docs/data.md)

## 数据与使用边界

景区 A 级评级附有出处和日期，只对应获评景区。来源置信度单独记录。地图坐标标示地点的大致位置，实际入口可能在别处。部分步道只收录了一段，出行前请核实路线、通行情况和交通信息。

收藏、备注、清单和语言偏好保存在 localStorage，暂不跨设备同步；清除网站数据会删除它们，请按需导出备份。网站会请求第三方底图服务，定位涉及浏览器权限，详见[隐私说明](docs/privacy.md)。

## 授权

项目原创代码与文档采用 [MIT License](LICENSE)，允许商业使用、修改和再分发，须保留版权及许可声明。[MIT 原文](https://opensource.org/license/mit)

**地点数据、底图和依赖各自沿用原许可。** OpenStreetMap 派生数据库采用 ODbL 1.0，维基导游摘录采用 CC BY-SA 4.0。5A 名录由 Lore Routes 按 CC BY-SA 4.0 发布，寻境已用 Wikidata（CC0）核实并更新其中 5 个景区的代表坐标。其余 72 条沿用上游标注的 OpenStreetMap 坐标，再分发条件仍待核实。[数据署名与许可](NOTICE.md) · [坐标核对记录](scripts/data/5a-coordinate-review.json) · [运行依赖声明](public/THIRD-PARTY-NOTICES.txt)

欢迎提交问题、数据纠错和 Pull Request，提交前请阅读[贡献说明](CONTRIBUTING.md)。安全问题请按[安全政策](SECURITY.md)报告。
