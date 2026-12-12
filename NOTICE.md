# 授权范围与第三方署名

根目录 [LICENSE](LICENSE) 的 MIT 授权适用于 Seekscape 原创代码与文档。第三方数据、依赖代码、底图与外部介绍页面保留原权利；截图中的底图和来源内容也不因截图随代码改为 MIT。

## 地点数据

下面是定位许可的入口，不取代各许可全文及逐条来源。源码快照（Zstandard）、网站 gzip 与对应 JSON 沿用相同许可。运行 `npm run data:restore` 可离线还原网站文件。索引、详情、去重映射和补充字段也须根据来源判断；仅将不同来源放在同一网站中不会将它们重新授权为 MIT。

| 数据或来源 | 当前许可与声明 | 本地入口 |
| --- | --- | --- |
| China 5A Scenic Areas by Lore Routes | 上游声明 CC BY-SA 4.0；原始坐标包含 Wikipedia、Wikidata、OSM 来源。寻境用 Wikidata（CC0）更新了 5 条坐标 | [当前名录](data-snapshot/scenic-areas.json.zst)、[许可全文](data-snapshot/static/LICENSE-5A.txt)、[坐标核对记录](scripts/data/5a-coordinate-review.json) |
| OpenStreetMap contributors / Geofabrik | ODbL 1.0；派生数据库、索引与地区详情保留署名和共享要求 | [SOURCES-osm.txt](data-snapshot/static/SOURCES-osm.txt)、[完整派生库](data-snapshot/osm-places.json.zst)、[额外 OSM 点位](data-snapshot/rated-osm-places.json.zst) |
| Wikidata | CC0 结构化数据；百科链接不代表百科正文获得 CC0 授权 | [SOURCES-extra.txt](data-snapshot/static/SOURCES-extra.txt) |
| 台湾官方观光数据 | 政府资料开放授权条款 1.0；保留官方来源与描述署名 | [SOURCES-extra.txt](data-snapshot/static/SOURCES-extra.txt) |
| GeoNames | CC BY 4.0，保留来源并说明修改 | [SOURCES-additional.txt](data-snapshot/static/SOURCES-additional.txt)、[许可全文](data-snapshot/static/LICENSE-CC-BY-4.0.txt) |
| Overture Maps Places | 按逐条 `upstream_sources` 保留来源与许可；当前记录含 CDLA-Permissive-2.0、Apache-2.0 | [SOURCES-additional.txt](data-snapshot/static/SOURCES-additional.txt)、[CDLA](data-snapshot/static/LICENSE-CDLA-Permissive-2.0.txt)、[Apache](data-snapshot/static/LICENSE-Apache-2.0.txt) |
| 维基百科地点简介 | 详情保留编者署名和固定修订链接。摘录可转为简体，寻境译写的条目另标明原文语言和译写者。摘录与译写均适用 CC BY-SA 4.0 | [补充字段](data-snapshot/additional-enrichments.json.zst)、[译写记录](scripts/data/coverage-review-2026-12.json)、[已评级地点补录](scripts/data/rated-visitor-profiles.json)、[许可全文](data-snapshot/static/LICENSE-CC-BY-SA-4.0.txt) |
| 苏州官方场馆、公园与文保资料，第八批全国重点文物保护单位 | 寻境据名录事实及发布机构资料撰写双语摘要，逐条标注来源与原文语言 | [来源注册表](data-records/sources.json) |
| Wikivoyage / 维基导游 | CC BY-SA 4.0。保留原文页面和已有修订号。新增双语简介保留维基导游编者署名、原文语言与改写说明 | [地点](data-snapshot/wikivoyage-places.json.zst)、[补充字段](data-snapshot/additional-enrichments.json.zst)、[逐条依据](scripts/data/rated-visitor-profiles.json)、[许可全文](data-snapshot/static/LICENSE-CC-BY-SA-4.0.txt) |
| 省级文旅部门 A 级名录 | 记录事实名称、评级、日期与官方出处；不对原政府附件声称开放授权 | [ratings-catalog.json](data-snapshot/ratings-catalog.json.zst)、[清洗用事实表](scripts/data/official-ratings.json) |
| geoBoundaries CHN ADM1 | 当前所用快照声明 Public Domain；仅用于行政归属回退 | [SOURCES-osm.txt](data-snapshot/static/SOURCES-osm.txt) |

万佛湖独立补充字段使用 OpenStreetMap 景区面的代表坐标，保留 ODbL 来源和修改说明。台湾观光署地方介绍的英文译写保留原记录、版本、原文语言及开放政府资料许可链接。天津公园与科技馆的短文由寻境据政务公开资料中的事实撰写，原始文件保留原有权利。[万佛湖原始对象](https://www.openstreetmap.org/way/1512884359) · [逐项核查记录](scripts/data/destinations-2026-11.json) · [台湾政府资料开放授权条款](https://data.gov.tw/license)

基础署名：

> China 5A Scenic Areas dataset by Lore Routes, CC BY-SA 4.0. Coordinates derived from Chinese Wikipedia, Wikidata and OpenStreetMap contributors.

> © OpenStreetMap contributors. Derived OSM database licensed under ODbL 1.0.

项目对数据做了类别筛选、中文简化、拼音生成、坐标精度处理、行政归属核验与去重；保留来源身份和版本，详情见[数据说明](docs/data.md)与[来源注册表](data-records/sources.json)。历史 `Retrieved` 字段的含义以台账说明为准，不能一概视为实际下载时间。

复用或分发派生数据库时，请保留适用的署名、许可、来源与修改说明。[ODbL 1.0 原文](https://opendatacommons.org/licenses/odbl/1-0/)规定数据库的共享与获取要求。当前 5A 名录仍包含 72 条上游标注为 OpenStreetMap 的坐标，继续保留其署名，再分发条件仍待核实。[5A 上游来源说明](https://github.com/tuansuwu/china-5a-scenic-areas#sources) · [发布检查](docs/open-source-checklist.md)

## 地图、外部内容与代码依赖

底图保留 OpenFreeMap、OpenMapTiles 与 OpenStreetMap contributors 署名。底图服务条款及数据授权见 [OpenFreeMap](https://openfreemap.org/) 和 [OSM copyright](https://www.openstreetmap.org/copyright)。外部文章、图片与商标保留原权利。

运行依赖包括 React / React DOM（MIT）、MapLibre GL JS（BSD-3-Clause）、Lucide（ISC，部分图标源自 MIT 授权的 Feather）及间接依赖；完整声明在 [public/THIRD-PARTY-NOTICES.txt](public/THIRD-PARTY-NOTICES.txt)，构建后位于 `/THIRD-PARTY-NOTICES.txt`。导入与构建工具的许可保留在各自软件包中；更新依赖时应重新生成并检查声明。
