# 数据、来源与更新

本页保留当前数据快照的详细说明；数量与日期不代表实时全国名录。代码授权见 [MIT](../LICENSE)，数据授权边界见 [NOTICE](../NOTICE.md)。

公开仓库包含来源配置、清洗规则和当时的逐文件索引；索引中的缓存路径及历史日志不代表这些文件随 Git 分发。原始缓存、不可变历史与详细日志留在本机，避免公开机器路径及请求细节。新的克隆可直接使用网站快照运行；重新抓取并清洗不保证逐字节复现未公开的历史响应。

## 源码中的压缩快照

[快照目录](../data-snapshot/)保存 14 份独立数据。每份都是原始 JSON 字节的 Zstandard 压缩包。完整 OSM 派生库只存一份，全国索引和 34 个地区的详情由导入与还原共用的函数生成。来源、许可证、元数据和审核摘要放在 [static/](../data-snapshot/static/)。这些文件按原名复制到网站的 `/data/`。

- **日常开发**用 `npm run dev`、`npm test` 或 `npm run build`。这些入口会离线核验快照并补齐 `public/data/`。只需展开数据时运行 `npm run data:restore`。整个 `public/data/` 都由 Git 忽略。
- **更新数据**沿用现有 `npm run data:*` 导入命令。成功后自动校验并重新打包。手工维护已发布数据时，可直接编辑 `data-snapshot/static/` 中的说明并运行 `npm run data:restore`。导入脚本会更新 `public/data/` 中的副本，打包时同步回源码目录。手工更新地点记录时，先保证 JSON、gzip 以及 OSM 视图一致，再运行 `npm run data:pack`。在保有原始缓存和历史记录的机器上运行 `npm run data:records` 更新台账。
- **校验内容**见 [manifest.json](../data-snapshot/manifest.json)。其中 `archives` 保存压缩包的 SHA-256，`files` 保存还原后 JSON 字节的 SHA-256（gzip 先解压）。日常还原会保护尚未打包的本地修改。

## 本版数据

<!-- release-counts -->
发布目录包括 200,192 个地点，覆盖国内 34 个省级行政区和海外名胜。默认旅行视图收录 71,002 个地点。

普通地点详情中，3,055 个有中文简介，2,284 个有英文简介，1,592 个兼有两种语言。另有 7,567 个地点提供至少一种语言的介绍链接。
<!-- /release-counts -->

统计来自最终发布的城市分片和地区详情，每个 ID 在各项统计中分别计数一次。更新发布数据后执行 `node scripts/release-coverage.mjs dist --update-docs` 可重新生成以上数字。下文按日期记录的历次复核保留当时口径。

2026-11-19 的各地区覆盖率、重复点处理和当时的缺口见[全国数据盘点与处理结果](coverage-2026-11-19.md)。

- **全国共 200,134 个地点**，覆盖全部 34 个地区。11 月 25 日复核后新增冯白驹故居与镇山民族文化村，前两轮分别补录 9 个场馆和 4 个 Wikidata 地点，前一轮扩充 29,798 个地点；保留原有 **169,664 个 OpenStreetMap 细地点**，快照 **2026-10-02**，来自 [Geofabrik 公开提取文件](https://download.geofabrik.de/asia/china.html)，统一按名称、类型、坐标及访问标签筛选。
- **浙江共 11,118 个地点，覆盖 11 个地级市**，含本次主题补入的阮公墩。全部来源合计：4,540 个山岳与溪谷点、2,031 个公园与花园、988 个宗教场所、957 个人文地点、760 个旅游景点、822 个湖海泉瀑点、447 个博物馆与展馆、312 个步道或分段、261 个观景点。数量表示地图记录，并非经过逐项核验的景区或推荐路线数量。
- 西湖周边细分地点包含九溪烟树（九溪十八涧别名）、九溪十八涧步道分段、十里琅珰及支线、五云山、北高峰、南高峰、宝石山、狮峰、老和山、寺庙和有名称的亭子；分别保留具体点位，不合并成一个西湖标记。
- **5A 上游汇编的 373 条记录**：来自 [Lore Routes / China 5A Scenic Areas](https://github.com/tuansuwu/china-5a-scenic-areas)，名单快照 **2026-08-04**。保持原来的 slug，不影响已有收藏和分享链接。
- 基础补充目录含 **288 个地点**，其中 241 个使用 Wikidata 坐标，47 个合并官方观光开放数据，保留来源 ID、名称、坐标和部分简短描述。
- 早期扩充批次独立增加 **23,366 个 Overture Places 点位、6,225 个 GeoNames 地物、184 个浙江维基导游地点、23 个与官方景区名称匹配的 OSM 村镇点位**。当时另为 84 个已有地点补充实际指南链接或来源英文名。各来源使用统一的身份、行政区与坐标检查，并排除明显的普通商业设施、行政标签与错位记录；保留每条记录的原始来源 ID。
- 五份省区名录和一份市级名录共 **3,615 条**，其中 485 条已对应地点，3,130 条待核。434 条写入地点评级，51 条继续使用较新的 5A 快照。浙江名单截至 2024-12-31，辽宁、山东、福建截至 2025-12-31，西藏表内注明截至 2026 年 8 月。石家庄市文旅局于 2026-01-19 发布市级名录。地图现有 5A 372、4A 202、3A 197、2A 29、1A 6 条。名录原始来源：[浙江](https://ct.zj.gov.cn/art/2025/1/21/art_1229678763_5447295.html)、[辽宁](https://whly.ln.gov.cn/whly/wlzt/sjly/ajjq/2026010617062543557/index.shtml)、[山东](http://whhly.shandong.gov.cn/art/2026/1/1/art_100554_10354829.html?xxgkhide=1)、[福建](https://wlt.fujian.gov.cn/zwgk/sjfb/cgcx/AJJQ/)、[西藏](https://wlt.xizang.gov.cn/zwgk_69/gkml/ggfw/202510/t20251023_505529.html)、[石家庄](https://wglj.sjz.gov.cn/columns/78ae016a-9b7c-4e84-9855-358e950c4b6b/201909/29/e180a7a4-1769-4748-b305-ad6cea23d762.html)。
- 双语介绍链接来自 Wikidata 的实际站点链接、中文维基百科 API 返回的对应条目，以及 Lore Routes 已发布的 sitemap `hreflang` 和页面语言链接。373 个原始 5A 点位均已找到中文和英文介绍链接，并补充了常见城市的英文名称。

数据并非完整的全国旅游景点清单，也未逐项核验最新评级、入口或开放情况。支持 **5A、4A、3A、2A、1A**，并提供“已收录 A 级景区”和“未记录 A 级”筛选。评级仅来自有日期的官方名录与原始 5A 数据，不推断游客星评分，不向景区内部的山峰、亭子、观景点或步道继承评级。较旧的省级名录不会覆盖较新的 5A 记录；详情显示评级日期和官方出处。未找到可靠坐标的官方记录保留在核对表中，不会生成地图点位。

运城关公故里文化旅游景区的上游汇编记录与后来发布的[文化和旅游部拟评公示](https://zwgk.mct.gov.cn/zfxxgkml/zykf/202611/t20261105_967575.html)有时间冲突。当前发布补丁保留地点和公示来源，暂缓采用汇编的 5A 评级。可筛选的 A 级记录为 806 条，其中 372 条为 5A。复核决定与别名见[审核记录](../scripts/data/search-and-rating-review.json)。

5A 名录中有 77 条原坐标标注来自 OpenStreetMap。逐条比对景区名称、行政区和范围后，广州长隆、蜈支洲岛、景德镇古窑、长影世纪城和伪满皇宫博物院改用 Wikidata 的 WGS 84 代表坐标，详情可打开对应的固定修订。核对表保留 Wikidata 项目、P625 声明与原始精度字段。其余 72 条保留上游坐标及待核原因，包含八里沟等由多个游览区组成的景区。改动只涉及坐标与坐标来源字段。[逐条核对记录](../scripts/data/5a-coordinate-review.json)

山峰点位不表示可通行的登山路线；OSM 步道长度来自地图几何，相连同名分段合并，但仍标记为分段，不能据此推断完整行程。其他来源的步道点只有位置和名称，不会编造长度或完整路线。坐标表示代表位置，不是地点边界或入口。原始数据中的人工近似坐标继续在详情中标记。

新数据用 OSM 行政区多边形、Wikidata 上级行政区身份确定省市，缺失时使用 geoBoundaries 公共领域边界作为归属回退；地图上的地区定位范围不参与归属判断。这些边界不作为官方边界绘制。身份或坐标无法可靠归属的 1,876 条候选记录已隔离，未导入；另排除 4 条只有岩石编号或落石事件描述的地图注记。通过同一 OSM 身份、可信实体和同名近邻去重，保留景区内独立命名的山峰、寺庙、观景点与路径。

OSM 导入审核见 `public/data/data-audit.json`；本次扩充与评级匹配审核见 `public/data/expansion-audit.json`，全部官方记录及匹配状态见 `public/data/ratings-catalog.json`。去重映射分别保存在 `osm-deduplication.json` 和 `additional-deduplication.json`。没有明确数据再利用许可的 GitHub 地点/轨迹库未导入；需要账号签名或缺少可用坐标的政府接口未强行拼接。全国覆盖的详细程度取决于公开来源，各地数量存在差异。
## 四个直辖市的城市字段核对（2026-12-06）

以已发布版本 `20261206-011242-f38f737f` 的城市分片为准，逐个复核 826 条缺少城市的记录。其中 819 条补入中英文城市名，地点 ID、代表坐标、区县和评级均保留原值。另有 13 条上游数据虽缺城市，发布前已有其他来源补齐，此次没有重复计入。

| 城市 | 原缺失 | 本次补入 | 保留待核 |
| --- | ---: | ---: | ---: |
| 北京市 | 316 | 315 | 1 |
| 天津市 | 47 | 47 | 0 |
| 上海市 | 333 | 333 | 0 |
| 重庆市 | 130 | 124 | 6 |

逐条比对了原来源 ID、经纬度、带 ISO 代码和 Wikidata 标识的 OSM 市界，并核对 geoBoundaries 的省级边界。两套边界不一致时，另查包含该点的 OSM 区县及其 Wikidata 上级。GeoNames 记录也核对了原库的一级区划代码。上海自然博物馆的 Wikidata 记录直接列出上海为行政上级。每条决定保留边界、来源证据或待核原因。[逐条核对记录](../scripts/data/municipal-city-review.json)

| 保留空值的原记录 | 证据分歧 |
| --- | --- |
| 盘山、谭山梁子、人头山 | GeoNames 的一级区划分别指向天津、湖北、贵州，与代表坐标落入的北京或重庆不符。 |
| 巫山、大巴山、巫山山脉 | 记录描述山系，两套边界对代表点归属的判定也不一致。 |
| 花垣县边城镇 | 来源名称指向湖南花垣县，代表坐标落在重庆秀山。 |

### 7 条留空记录的复核

在上述 826 条中，最终有 819 条补入直辖市，1 条改归湖南湘西，6 条城市留空。7 条均保留原 ID。每条记录的来源、坐标分歧和决定可从[复核记录](../scripts/data/municipal-city-followup.json)追溯。

| 地点 | 城市字段 | 核对依据 |
| --- | --- | --- |
| 花垣县边城镇 | 湘西土家族苗族自治州 | 湖南省民政厅的区划表第 40 页将边城镇（433124101）列在花垣县。原坐标在两套边界中分别落入重庆和贵州，保留原值并标为待核，地图不显示该点。[乡级区划表](https://mzt.hunan.gov.cn/mzt/xxgk/tjsj/202512/33884260/files/ccbef5cb9c9d4aca860094483bc48145.pdf#page=40) · [湖南省民宗委边城镇资料](https://mzw.hunan.gov.cn/mzw/ztzl/tjjb/sfjy/201809/t20180926_5103142.html) |
| 盘山 | 留空 | 北坡在北京平谷，南坡在天津蓟州。该 ID 指山体。[北京旅游网平谷地貌资料](https://www.visitbeijing.com.cn/article/47QlDWAFKRT) |
| 巫山 | 留空 | GeoNames 将该地物列为山脉。重庆市民政局记述其分布于鄂、渝、湘交界。[巫山地名资料](https://mzj.cq.gov.cn/sy_218/bmdt/mzyw/202403/t20240307_13011798.html) |
| 巫山山脉 | 留空 | Overture 的名称明确指山脉，其在巫山县附近的代表点不能确定整条山脉的城市。[巫山地名资料](https://mzj.cq.gov.cn/sy_218/bmdt/mzyw/202403/t20240307_13011798.html) |
| 大巴山 | 留空 | GeoNames 将其列为山脉，重庆市民政局记载了大巴山脉跨省延伸的范围。[城口地名资料](https://mzj.cq.gov.cn/sy_218/bmdt/mzyw/202405/t20240501_13175604.html) |
| 谭山梁子 | 留空 | 两套边界把点落在重庆，原始地名记录指向湖北恩施。未查到能把山名、位置与辖区对应起来的官方条目。[原始地名记录](https://www.geonames.org/8409079/) |
| 人头山 | 留空 | 原始地名记录指向贵州遵义，两套边界分别指向重庆和贵州。附近的合溪镇与贵州接壤，当地资料未确认这座同名山在哪一侧。[合溪镇地名资料](https://mzj.cq.gov.cn/sy_218/bmdt/mzyw/202402/t20240206_12912919.html) |

`npm run data:municipalities` 依次应用两轮决定并重算省级统计。带 `-- --evidence` 时，脚本重跑首轮空间核对并校验本轮引文快照。新城市筛选使用更新后的归属，两个旧版本的分片仍可按原 ID 查到地点。

## 11 月 25 日的地点复核

全国 200,134 个地点中，70,944 个默认可发现。普通详情的中文简介覆盖 2,693 个、英文 1,934 个，两种都有的为 1,237 个。默认旅行地点中 1,155 个有双语简介。普通详情也可按 ID 展示主题导语，410 个主题成员中有 254 个原先仅在主题内有正文。上述简介统计只计地点自身的字段。至少配置一个地点介绍链接的有 7,509 个。

- 万佛湖保留原 ID，通过独立补充字段引用同名 OSM 景区面的代表点。网站注明原对象与 ODbL，原始 5A 来源文件仍保存上游坐标。武陵山大裂谷在重庆涪陵，原始点偏到贵州，缺少已核实的新代表坐标，保留可搜索和收藏的原 ID，地图位置待核。
- 核查 15 个湖泊或洞口的评级，并逐项比较 35 个同名歧义的官方条目。15 个地点撤下其范围不足以证实的独立评级，相关官方资料与候选 ID 保留在名录中。9 组找到与获评范围对应的现有景区，26 组保留歧义状态。
- 为 50 个原有默认地点补全双语正文，含天津 5 个、台湾 25 个；各条保留原来源、原文语言和译写信息。20 条城市指南候选中，2 条新增、6 条关联已有地点、12 条继续待核。两条新增记录的代表坐标来自已存档的维基导游模板。
- 可用 `npm run data:review` 离线复用冻结的编辑决策、重新生成主题、核验并打包；`npm run data:records` 单独更新本地台账。确需复核原始政府资料时，运行 `npm run data:review -- --sources`，默认先核验既有缓存。完整记录包含逐条依据及结果。[地点、评级及候选决定](../scripts/data/destinations-2026-11.json) · [采集与处理台账](../data-records/README.md)
- 发布构建的 34 地区 × 10 类别表可用 `node scripts/release-coverage.mjs dist` 重新生成，输出到标准输出。每行简介和介绍链接以该行全部地点为分母，“默认内”以该行默认地点为分母。[发布覆盖表](review-2026-11-25/release-coverage.tsv)

## 普通地点简介（2026-11-20）

下表按普通详情页的本地正文统计。每个地点在每栏只计一次，两个语言栏可以重叠。主题卡片与只提供外部链接的地点另计。

| 范围 | 地点数 | 有中文简介（前 → 后） | 有英文简介（前 → 后） | 中英文都有（前 → 后） |
| --- | ---: | ---: | ---: | ---: |
| 苏州市 | 1,136 | 105 → 125 | 100 → 121 | 99 → 120 |
| 全国 | 200,132 | 2,668 → 2,690 | 1,854 → 1,885 | 1,154 → 1,187 |

- 本轮补齐苏州默认旅行列表前 30 个地点的双语简介，并为全国另外 12 个博物馆、公园等地点补入先前缺少的语言。译写保留原始修订、作者署名与许可。[苏州地方志](https://dfzb.suzhou.gov.cn/dfzb/szdq/202404/08e1848842064342ae73ad25ea9496c2.shtml) · [金鸡湖英文资料](https://english.suzhou.gov.cn/szsenglish/sz5ajjq/201911/6a15e9b2cadf4c76bee53b4c2e8bdf12.shtml)
- 苏州市政府与园林局资料用于撰写 11 处场馆、5 座公园的中英文介绍。能找到官方英文介绍的场馆使用真实英文链接。根据另一语言撰写的内容在来源旁标注原文语言。[苏州场馆资料](https://www.suzhou.gov.cn/szsrmzf/bmwj/202502/69c1ccce20a84cb3a31eeb8252780966.shtml) · [公园绿地](https://ylj.suzhou.gov.cn/szsylj/gyld/nav_list.shtml)
- 苏州文保名录用中文主名与区县核对。有多个地图候选的保留待核。全国名录按独立编号、名称、省份与区县核对。文保年代、重建年代与景区评级分别处理。[苏州文保名录](https://wglj.suzhou.gov.cn/szwhgdhlyj/whbf/list_tt.shtml) · [第八批全国重点文物保护单位](https://www.forestry.gov.cn/main/4815/20191016/173000319923859.html)
- 全国百科摘录逐语言核对实体编号和坐标。苏州缺少编号的中文记录，另要求唯一同名及 250 米内的条目坐标。摘录显示对应修订的永久链接、编者署名及许可。上一轮有 1,550 个地点补入或扩写了简介，涉及全部 34 个地区。[摘录许可](https://creativecommons.org/licenses/by-sa/4.0/)
- 复跑使用 `npm run data:coverage`。逐条来源、匹配状态及拒绝原因见本地 `.cache/additional/suzhou-intro-audit.json`、`article-intro-audit.json`、`national-heritage-intro-audit.json` 和 `coverage-matches.json`。苏州仍有 1,010 个地点缺少两种语言的正文。

## 世界名胜

13 个世界主题收录 66 个不同地点，包括 58 个海外新地点和 8 个中国目录已有地点。58 个新地点共涉及 29 个国家，跨国瀑布与界山共享一个地点 ID。网站汇总目录与地方分片合并统计，国内导入流水线保留其原始统计口径。

运行 `npm run data:world` 可按固定 Wikidata ID 与英文条目核验身份、国家和坐标，并生成地点、主题与压缩快照。默认复用通过校验的缓存，显式 `-- --refresh` 才重新获取匹配的来源。Wikidata 修订与条目版本保存在本地审核表，网站标出代表坐标与资料链接。中英文简介为寻境编写，资料包括 UNESCO、博物馆或管理机构官网以及逐条核对的百科资料。选题与别名见[世界名胜编辑目录](../scripts/data/world-landmarks.json)。

## 主题地图

手工编排主题的双语简介、成员顺序、稳定地点 ID 与参考链接保存在 [编辑目录](../scripts/data/theme-guide.json)。有明确成员的传统名录和遗产系列标为名录，其他选点标为寻境选编。香港四条长途远足径的 40 个分段按渔护署编号自动编排，详情列有中英文起终点及路线图。可按 20 类兴趣、范围、地区和地点别称查找。地区筛选将本地主题排在前面，跨省主题打开后展示整组。

西湖阮公墩与三座香港灯塔的 Wikidata 身份、坐标和语言链接通过 `npm run data:landmarks` 维护。运行时复用已验证的来源缓存，并按原 ID 合并到地点目录。

执行 `npm run data:themes` 可从已发布目录重新生成主题点位与简介。脚本按 ID 关联数据，检查成员缺失、重复和双语字段，仅在校验通过后替换静态主题包。该步骤写处理台账并更新索引。普通构建直接使用已有主题包。来源与许可见[主题数据说明](../data-snapshot/static/SOURCES-themes.txt)。

## 更新数据

```sh
npm run data:sync
```

依次同步并校验 5A 数据、补充数据、出版社的双语介绍链接、全国 OSM 数据，再运行开放地点扩充和已核对官方名录的坐标匹配。各步骤也可以单独运行：

```sh
npm run data:extra
npm run data:links
npm run data:osm
npm run data:expand
```

导入缓存位于忽略的 `.cache/data/`，默认持续复用通过校验的缓存；不再因超过 24 小时自动重新抓取。修改请求参数会产生独立缓存。需要强制更新时：

```sh
npm run data:extra -- --refresh
npm run data:links -- --refresh
npm run data:osm -- --refresh
```

OSM 导入需要 Python 3；脚本自动在 `.cache/import-env/` 创建虚拟环境，并安装固定版本 `osmium` 与 `shapely`。原始提取文件和行政区/百科响应缓存在 `.cache/osm/`，首次下载约 1.9 GB，需要额外空间生成中间文件。再次运行优先复用缓存；`--refresh` 重新下载原始提取文件。更新期间只在本地生成静态数据，浏览网站不依赖这些导入工具。

`data:expand` 复用 OSM 行政区多边形与已核对的上级行政区，先运行 `data:osm`。GeoNames、Overture 与维基导游响应缓存在 `.cache/additional/`。Overture 固定到 `2026-09-23.1` 发布版，按全国 34 个地区的多边形包围盒下载，再用真实多边形确定省市；分文件缓存允许中断后继续，下载范围不会用来直接认定行政归属。只筛选自然、文化与游览类型，不导入普通商业商户；来源的存在置信度只用于筛选，不表示游客评分。官方历史名单存于 `scripts/data/official-ratings.json`，重跑匹配不表示名单已经更新到今天。

扩充脚本同样使用缓存快照；更新来源响应时可使用 `npm run data:expand -- --refresh`，更新 Overture 发布版或官方名单需明确修改对应发布号或名单与日期。新名称只按中文名或记录的中文别名、类型、行政区与距离去重，不会仅凭相同拼音合并。旧地点 ID 保留，分类冲突或坐标偏差过大的候选进入审核表。

Wikidata 查询有范围与数量限制，补充数据包含精选地点并要求双语资料，因此不同快照的点位数量可能不同。导入检查实际地理范围，排除不属于相应区域的坐标、消歧义词条、已标记撤销的机构和重复身份。台湾官方记录仅在规范化名称一致、距离小于 3 公里时合并，避免同名地点误匹配。原有 5A 百科链接须通过坐标邻近检查；找不到可信匹配时保留可用的原始来源。

构建不会自动联网同步；更新后应检查数据变化、运行测试并重新构建。数据和许可文件位于 `public/data/`，元信息记录各来源数量及处理日期；准确抓取时间以本地历史台账为准。
## 本地抓取与清洗台账

统一入口见 [data-records/README.md](../data-records/README.md)。[逐文件台账](../data-records/inventory.json) 记录原始下载、源响应、筛选结果、清洗中间文件、隔离表、审核与网站数据的存放位置、来源页面/下载地址、版本日期、大小、SHA-256、抓取时间证据和相关清洗步骤。[清洗规则](../data-records/pipeline.json) 列出每一步的输入输出、脚本和筛选/去重/评级匹配规则。

```sh
npm run data:records               # 只盘点现有本地文件，不联网
npm run data:base                  # 校验 5A 名录并应用已核实的坐标
npm run data:base -- --review-coordinates  # 离线应用已记录的坐标核对结果
npm run data:sync -- --refresh     # 明确重新获取全部流水线数据
```

所有 `data:base/extra/links/osm/expand/sync` 命令都会在 `data-records/history/` 追加获取、复用、失败及处理记录；清洗步骤保存开始/结束时间、输入输出哈希、代码版本、规则、日志与审核表版本，日志位于 `data-records/logs/`。新抓取的原始响应和旧缓存版本按内容哈希保存于 `.cache/provenance/snapshots/`，后续覆盖当前缓存不会覆盖历史版本。原始 HTTP 响应、Overture 范围查询结果与处理产物明确区分。

旧缓存并非都有精确抓取时间：OSM 原始下载清单已记录时间，其他很多旧文件只能确认本地修改时间。台账会将未知抓取时间写为 `null`，不会把文件修改、重新清洗或本次补录时间当作旧数据抓取时间。早期未保留的请求参数、失败请求和已覆盖版本无法追补；四省原始 XLSX、逐行检查与事实结果仍保留，原逐表解析的临时命令未全部保留。后续通过统一命令自动留下完整记录；手工抓取也应使用记录工具或在台账中注明证据。

这些台账和原始缓存不随网站发布。备份时请同时保留 `data-records/` 及 `.cache/` 中的数据与 `provenance/` 目录；依赖虚拟环境可重建。
## 授权与署名

5A 数据由原项目声明为 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)，授权文本保存在 `public/data/LICENSE-5A.txt`。原始坐标来源包含中文维基百科（CC BY-SA 4.0）、Wikidata（CC0）与 OpenStreetMap contributors（ODbL 1.0）。当前名录包含寻境依据 Wikidata CC0 结构化数据更新的 5 条坐标。

> China 5A Scenic Areas dataset by Lore Routes, CC BY-SA 4.0. Coordinates derived from Chinese Wikipedia, Wikidata and OpenStreetMap contributors.

补充数据采用 [Wikidata 的 CC0 结构化数据](https://www.wikidata.org/wiki/Wikidata:Data_access)；台湾数据来自[官方景点数据集](https://data.gov.tw/dataset/7777)，采用[政府资料开放授权条款 1.0](https://data.gov.tw/license)。网页不打包维基百科文章正文或远程图片；台湾观光描述保留来源署名。补充署名保存在 `public/data/SOURCES-extra.txt`。

新增 OSM 派生数据库单独按 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 发布，并提供完整 `public/data/osm-places.json.gz` 下载，保留 OpenStreetMap contributors 署名。其他数据源保持各自许可。行政区上级身份使用 Wikidata CC0，归属回退使用 [geoBoundaries CHN ADM1](https://www.geoboundaries.org/api/current/gbOpen/CHN/ADM1/) 声明的 Public Domain 数据（2019 年边界），完整说明见 `public/data/SOURCES-osm.txt`。

GeoNames 名称与 WGS84 坐标采用 [CC BY 4.0](https://download.geonames.org/export/dump/readme.txt)。[Overture Places](https://docs.overturemaps.org/guides/places/) 保留每条记录的上游来源与许可，采用 CDLA-Permissive-2.0、Apache-2.0 或 CC0；其存在置信度不会展示为星级。额外村镇景区的 OSM 数据单独发布在 `rated-osm-places.json.gz`。维基导游地点和指南链接采用 [CC BY-SA 4.0](https://en.wikivoyage.org/wiki/Wikivoyage:Copyleft)，新地点保留来源条目的版本 ID；不打包指南正文、图片、旧票价或开放时间。各来源说明见 `SOURCES-additional.txt`。

省级 A 级名录仅记录有出处的事实名称、评级与日期；不声称原政府附件采用开放许可，也不重新分发原附件和整篇政府文本。匹配记录保留各省官方页面链接与名录日期。

底图保留 OpenFreeMap、OpenMapTiles 和 OpenStreetMap 的地图署名，详见 [OpenFreeMap](https://openfreemap.org/) 与 [OpenStreetMap copyright](https://www.openstreetmap.org/copyright)。公共底图服务无 SLA 保证。


## 地区选点与资料补充

选定地区或城市后，旅行地点首屏最多展示八处。默认优先采用当前语言有介绍的独立去处，并兼顾类型和省内城市。兴趣按钮取自当地可选地点。「全部旅行地点」展开当前范围的旅行目录，「全部细节」还能找到内部地物和步道分段。景区内看点按已核对的地点 ID 和来源关联，可以跨越附近搜索的十公里范围。

`npm run data:outings` 用导入环境重新核对景区资料、匹配第七批全国重点文物保护单位名录和缺少中文介绍的城市条目。名录只采用名称、省份、区县唯一匹配的记录。对简介仍为空的地区，另查文旅部景区目录和地方政府、文化机构原文。每段补写的中英文介绍关联具体地点及来源页。中文百科介绍保留原修订、精确匹配所用坐标和授权。已接受映射保存在 `scripts/data/`，未决候选、原因及原始响应留在本地台账。日常测试和构建使用已打包的快照。

首次在新工作目录运行这项数据更新时，可用 `python3 -m venv .cache/import-env` 创建导入环境，再运行 `.cache/import-env/bin/python -m pip install -r scripts/requirements-import.txt`。
