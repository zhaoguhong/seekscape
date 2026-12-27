# 本地数据台账

生成于 2026-12-26T05:53:07.771Z；当前网站 200,197 个地点。此命令只读本地数据并写台账，不请求外部数据。

- [完整逐文件记录](./inventory.json)：1089 个文件，包含相对路径、来源/下载地址、快照、字节数、SHA-256、清洗步骤和历史事件。
- [来源配置](./sources.json)、[清洗规则与输入输出](./pipeline.json)。
- 追加的抓取与处理历史 `history/` 和每次处理的完整日志 `logs/` 仅在本机保留，不随 Git 分发；原始响应/审核表版本保存在 `.cache/provenance/snapshots/<SHA-256>/`。
- 完整去重、排除、评级状态表的具体路径与哈希在台账中，审核摘要在 inventory.processing。

## 时间的含义

当前 554 个文件具有已留存的实际抓取时间证据；其余不编造时间。
`downloadedAt: null` 表示历史抓取时未记录。`lastLocalWriteAt` 只是文件修改时间，可能来自下载、复制或清洗。`metadata.retrievedAt` 与旧 extraction.retrievedAt 是处理/发布时间，不能表示全部来源刚刚重新抓取。来源的 snapshot/version 又是独立的名单截止日期或发布版本。所有机器时间使用 UTC；北京时间加 8 小时。

## 来源与清洗

| 来源 | 版本/截止日期 | 本地来源及缓存文件 | 已留存抓取时间（UTC） | 清洗步骤 ID |
| --- | --- | ---: | --- | --- |
| 寻境主题编选与参考资料 | 2026-11-19 | 1 | 旧抓取时间未完整记录；见文件修改时间与证据 | theme-atlas |
| Lore Routes | 2026-08-04 | 111 | 旧抓取时间未完整记录；见文件修改时间与证据 | base-5a、base-coordinate-review、publisher-links |
| Wikidata | 各条记录/来源快照 | 226 | 2026-11-18T17:30:15.624Z 至 2026-12-02T15:56:25.590Z（204 个时间） | extra-places、base-coordinate-review、admin-parents、theme-landmarks、place-profile-extraction、world-landmarks |
| 维基百科真实中英文链接与实体核对 | 各条记录/来源快照 | 255 | 2026-11-20T01:23:49.203Z 至 2026-12-02T15:17:44.871Z（217 个时间） | extra-places、zhejiang-links、article-profiles、sparse-city-profiles |
| Taiwan tourism open data | 各条记录/来源快照 | 4 | 旧抓取时间未完整记录；见文件修改时间与证据 | extra-places、additional-import、coordinate-followup-evidence、destination-review |
| OpenStreetMap contributors / Geofabrik | 2026-10-02T20:21:34Z | 38 | 2026-10-03T17:28:03.222Z 至 2026-10-03T17:33:49.425Z（3 个时间） | osm-extraction、coast-search-review、osm-pavilions、osm-assignment、osm-import、osm-subarea-evidence、osm-subarea-apply、rated-osm-extraction、location-evidence、coordinate-followup-evidence、destination-review |
| geoBoundaries 行政归属回退 | 2019 geometry / CHN-ADM1-43563684 | 2 | 旧抓取时间未完整记录；见文件修改时间与证据 | osm-assignment、additional-assignment |
| GeoNames | 各条记录/来源快照 | 14 | 旧抓取时间未完整记录；见文件修改时间与证据 | coast-search-review、additional-extraction、additional-assignment、additional-import |
| Overture Maps Places | 2026-09-23.1 | 33 | 2026-12-20T04:52:27.858Z 至 2026-12-20T04:56:39.689Z（3 个时间） | additional-extraction、additional-assignment、additional-import、coordinate-followup-evidence |
| Wikivoyage / 维基导游 | 各条记录/来源快照 | 32 | 2026-11-19T14:32:55.672Z 至 2026-12-20T04:06:18.834Z（14 个时间） | wikivoyage-extraction、additional-import、city-guide-extraction、coordinate-followup-evidence、destination-review |
| 浙江省文旅部门 · A 级名录 | 2024-12-31 | 5 | 旧抓取时间未完整记录；见文件修改时间与证据 | official-catalog-history、additional-import |
| 辽宁省文旅部门 · A 级名录 | 2025-12-31 | 6 | 旧抓取时间未完整记录；见文件修改时间与证据 | official-catalog-history、additional-import |
| 山东省文旅部门 · A 级名录 | 2025-12-31 | 5 | 旧抓取时间未完整记录；见文件修改时间与证据 | official-catalog-history、additional-import |
| 福建省文旅部门 · A 级名录 | 2025-12-31 | 5 | 旧抓取时间未完整记录；见文件修改时间与证据 | official-catalog-history、additional-import |
| 自然保护区/风景名胜区公告（研究材料，未导入） | 2026-06-23 | 1 | 旧抓取时间未完整记录；见文件修改时间与证据 |  |
| 西藏自治区文旅部门 · A 级名录 | 2026-08 (table cutoff) | 2 | 2026-11-19T14:39:40.700Z | tibet-ratings-extraction、additional-import |
| 石家庄市文旅部门 · A 级名录 | 2026-01-19 (municipal list publication) | 2 | 2026-11-19T15:13:20.840Z | shijiazhuang-ratings-extraction、additional-import |
| 香港渔农自然护理署郊野公园远足径 | 各条记录/来源快照 | 4 | 2026-11-19T15:14:47.660Z 至 2026-11-19T15:15:37.606Z（3 个时间） | hk-trails-extraction、additional-import |
| 苏州市政府、文旅局及园林局 · 场馆、公园和文物名录 | 各条记录/来源快照 | 13 | 2026-11-20T01:22:15.807Z 至 2026-11-20T01:26:18.081Z（9 个时间） | ordinary-profiles、additional-import |
| 国务院 · 第八批全国重点文物保护单位 | 国发〔2019〕22号 | 4 | 2026-11-20T01:28:08.849Z | national-heritage-profiles、additional-import |
| 苏州地方志、水务局及市级部门地点资料 | Dated municipal articles and lake registers at the recorded URLs | 11 | 2026-11-20T03:43:21.084Z 至 2026-11-20T03:46:06.595Z（11 个时间） | ordinary-profiles、additional-import |
| 文化和旅游部 · 国家5A级旅游景区名录 | 2025-03-11 (national list cutoff) | 2 | 2026-11-25T04:33:35.802Z | destination-review-evidence、destination-review |
| 重庆市政府景区简介 | 2026-06-04 (page publication) | 2 | 2026-11-25T04:33:36.114Z | destination-review-evidence、destination-review |
| 天津市财政局 · 南翠屏公园养管报告 | 2019 municipal final accounts, Nancuiping Park project performance report | 1 | 2026-11-25T04:33:40.707Z | destination-review-evidence、destination-review |
| 天津市政府英文网 · 天津科学技术馆 | 2024-01-01 (article date) | 1 | 2026-11-25T04:33:40.956Z | destination-review-evidence、destination-review |
| 海口市公共资源交易中心 · 冯白驹故居 | 2024-05-15 (notice publication) | 1 | 2026-11-25T04:33:41.233Z | destination-review-evidence、destination-review |
| 国家民委 · 中国少数民族特色村寨 | 2017-03-24 (published notice) | 1 | 2026-11-25T04:33:41.639Z | destination-review-evidence、destination-review |
| 文化和旅游部 · 拟确定国家5A级旅游景区公示 | 2026-11-05 (proposed designations) | 1 | 2026-12-01T15:59:11.748Z | destination-review-evidence、destination-review |
| 国务院 · 第七批全国重点文物保护单位 | 国发〔2013〕13号 | 2 | 2026-12-02T15:05:17.897Z 至 2026-12-02T15:05:55.065Z（2 个时间） | heritage-2013-extraction、destination-review |
| 维基文库 · 国发〔2013〕13号表格转录 | 国发〔2013〕13号；HTML revision in source | 1 | 2026-12-02T15:06:35.022Z | heritage-2013-extraction、destination-review |
| 福建省政府 · 鼓浪屿历史社区及地标 | 2024-08-30 publication | 1 | 2026-12-02T15:13:15.544Z | destination-review-evidence |
| 文化和旅游部 · 神农架生态旅游区 | MCT destination record 34978; no publication date displayed | 1 | 2026-12-02T15:15:37.799Z | destination-review-evidence |
| 文化和旅游部 · 景区介绍目录 | Live directory; acquisition date recorded separately | 20 | 2026-12-02T15:21:41.531Z 至 2026-12-02T15:29:30.992Z（20 个时间） | mct-visitor-directory、destination-review |
| 地方及中央政府公开景点资料 · Regional destination sources | Individually verified public pages; retained file checksum and retrieval date per record | 24 | 2026-12-02T15:28:51.099Z 至 2026-12-02T15:30:41.045Z（23 个时间） | regional-visitor-evidence、destination-review |
| 世界名胜 · 维基百科条目事实核对 | 各条记录/来源快照 | 13 | 2026-12-02T15:55:22.958Z 至 2026-12-02T15:56:26.251Z（13 个时间） | world-landmarks、theme-atlas |
| 寻境世界名胜选编与机构参考页 | Per editorial catalog revision | 1 | 旧抓取时间未完整记录；见文件修改时间与证据 | world-landmarks、theme-atlas |
| 七条待核地名的行政区划及地方地名资料 | Individual public document identified by URL and SHA-256 | 8 | 2026-12-06T02:55:09.429Z 至 2026-12-06T02:55:10.226Z（6 个时间） | municipal-followup-evidence、municipal-city-apply |
| 新疆维吾尔自治区政府 · 天山天池景区介绍 | Public page identified by URL and archived SHA-256 | 2 | 2026-12-19T17:09:01.097Z | destination-review-evidence、destination-review |
| 文化和旅游部 · 贺兰口岩画遗址 | Public page identified by URL and archived SHA-256 | 2 | 2026-12-19T17:09:01.402Z | destination-review-evidence、destination-review |
| 文化和旅游部 · 泗洪洪泽湖湿地 | Public page identified by URL and archived SHA-256 | 2 | 2026-12-19T17:09:01.819Z | destination-review-evidence、destination-review |
| 北京市退役军人事务局 · 国务院第一批国家级抗战纪念设施、遗址名录 | Public page identified by URL and archived SHA-256 | 2 | 2026-12-19T17:09:02.068Z | destination-review-evidence、destination-review |
| 海口市公共资源交易中心 · 丘浚故居及周边区域保护提升项目 | Public page identified by URL and archived SHA-256 | 2 | 2026-12-19T17:09:02.339Z | destination-review-evidence、destination-review |
| 长治市人民政府 · 八泉峡航线 | Public page identified by URL and archived SHA-256 | 2 | 2026-12-19T17:09:02.769Z | destination-review-evidence、destination-review |
| 海口市公共资源交易中心 · 海南省规划展览馆生态资源厅改造项目 | Public page identified by URL and archived SHA-256 | 2 | 2026-12-19T18:20:51.263Z | destination-review-evidence、destination-review |
| 海口市公共资源交易中心 · 海口骑楼建筑历史文化街区保护提升项目 | Public page identified by URL and archived SHA-256 | 2 | 2026-12-19T18:20:25.136Z | destination-review-evidence、destination-review |
| 海南日报 · 丝路遗迹三庙三塔 | Public page identified by URL and archived SHA-256 | 2 | 2026-12-19T18:20:25.549Z | destination-review-evidence、destination-review |
| 海南日报 · 楮墨留真迹 千年传遗风 | Public page identified by URL and archived SHA-256 | 2 | 2026-12-19T18:20:25.606Z | destination-review-evidence、destination-review |
| 海南省通信管理局 · 海南省规划展览馆展厅介绍 | Public page identified by URL and archived SHA-256 | 2 | 2026-12-19T18:22:14.580Z | destination-review-evidence、destination-review |
| 国家公园季刊《在地人獻寶，漫遊溪仔口海岸》 | Article 9809, content SHA-256 in the coordinate review | 3 | 2026-12-20T04:53:45.478Z | coordinate-followup-evidence、destination-review |
| 台湾施旅行 第 4063 篇（里港公园异名及所在路段） | Article 4063, content SHA-256 in the coordinate review | 3 | 2026-12-20T04:54:35.522Z | coordinate-followup-evidence、destination-review |

原文件在 `.cache/data/`、`.cache/osm/`、`.cache/additional/` 与 `.cache/data-research-2026-10-04/`；网站产物在 `public/data/`。Overture 缓存是按类别/范围筛选后的远程查询结果，并非全球原始 Parquet 全量文件。研究页面/样本、未导入候选、QA 产物已分别标记，原始政府附件仅本地保留。

## 后续复用与更新

`npm run data:records` 重新盘点本地缓存；不会联网抓取。正常 `data:base/extra/links/osm/expand/sync` 优先复用匹配的缓存，取消旧的 24 小时自动失效。每次获取或复用均追加历史，不覆盖原抓取时间。数据处理同时记录开始/结束、命令、脚本与输入输出哈希、规则、成功/失败、日志与审核表版本。

显式更新某类数据可运行 `npm run data:expand -- --refresh` 等；全部更新使用 `npm run data:sync -- --refresh`。发布版本号及官方名录更新仍需明确改配置/事实名录；刷新不会自动把历史名单变成今日名单。首次缺失缓存、请求参数变化或完整性检查失败时需要获取新数据。部分旧 API 缓存没有原请求参数，不能保证安全复用时会建立新的参数匹配缓存。

原始缓存和版本保存在本机，未随网页发布。备份项目时应同时保留 `data-records/`、`.cache/data/`、`.cache/osm/`、`.cache/additional/`、`.cache/data-research-*/` 和 `.cache/provenance/`；这些原始缓存依旧被 .gitignore 忽略。

## 历史记录的边界

- 部分旧抓取时间及完整 API 请求参数当时没有记录；文件修改时间单独保留，不能改称抓取时间。
- 已经被覆盖的旧版本与未留存的失败请求，无法仅凭现存缓存复原。
- 当时逐表解析的临时命令未全部留存，无法复原每一条历史执行命令；原始 XLSX、逐行 inspection 和结果均在本地保留。

本次补录只根据现存文件、OSM 下载清单、原研究记录和审核报告重建证据；未把补录时间伪装成旧数据的下载时间。当前历史目录从本次补齐起连续记录。
