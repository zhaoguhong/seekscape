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
发布目录包括 200,197 个地点，覆盖国内 34 个省级行政区和海外名胜。默认旅行视图收录 71,002 个地点。

普通地点详情中，3,114 个有中文简介，2,352 个有英文简介，1,691 个兼有两种语言。另有 7,574 个地点提供至少一种语言的介绍链接。
<!-- /release-counts -->

统计来自最终发布的城市分片和地区详情，每个 ID 在各项统计中分别计数一次。更新发布数据后执行 `node scripts/release-coverage.mjs dist --update-docs` 可重新生成以上数字。下文按日期记录的历次复核保留当时口径。

2026-11-19 的各地区覆盖率、重复点处理和当时的缺口见[全国数据盘点与处理结果](coverage-2026-11-19.md)。

- **2026 年 12 月 12 日的国内目录共 200,134 个地点**，覆盖全部 34 个地区。11 月 25 日复核后新增冯白驹故居与镇山民族文化村，前两轮分别补录 9 个场馆和 4 个 Wikidata 地点，前一轮扩充 29,798 个地点；保留原有 **169,664 个 OpenStreetMap 细地点**，快照 **2026-10-02**，来自 [Geofabrik 公开提取文件](https://download.geofabrik.de/asia/china.html)，统一按名称、类型、坐标及访问标签筛选。
- **浙江共 11,118 个地点，覆盖 11 个地级市**，含本次主题补入的阮公墩。全部来源合计：4,540 个山岳与溪谷点、2,031 个公园与花园、988 个宗教场所、957 个人文地点、760 个旅游景点、822 个湖海泉瀑点、447 个博物馆与展馆、312 个步道或分段、261 个观景点。数量表示地图记录，并非经过逐项核验的景区或推荐路线数量。
- 西湖周边细分地点包含九溪烟树（九溪十八涧别名）、九溪十八涧步道分段、十里琅珰及支线、五云山、北高峰、南高峰、宝石山、狮峰、老和山、寺庙和有名称的亭子；分别保留具体点位，不合并成一个西湖标记。
- **5A 上游汇编的 373 条记录**：来自 [Lore Routes / China 5A Scenic Areas](https://github.com/tuansuwu/china-5a-scenic-areas)，名单快照 **2026-08-04**。保持原来的 slug，不影响已有收藏和分享链接。
- 基础补充目录含 **288 个地点**，其中 241 个使用 Wikidata 坐标，47 个合并官方观光开放数据，保留来源 ID、名称、坐标和部分简短描述。
- 早期扩充批次独立增加 **23,366 个 Overture Places 点位、6,225 个 GeoNames 地物、184 个浙江维基导游地点、23 个与官方景区名称匹配的 OSM 村镇点位**。当时另为 84 个已有地点补充实际指南链接或来源英文名。各来源使用统一的身份、行政区与坐标检查，并排除明显的普通商业设施、行政标签与错位记录；保留每条记录的原始来源 ID。
- 五份省区名录和一份市级名录共 **3,615 条**，其中 503 条已对应地点，3,112 条待核。442 条写入地点评级，61 条保留已有 5A 评级及日期。浙江名单截至 2024-12-31，辽宁、山东、福建截至 2025-12-31，西藏表内注明截至 2026 年 8 月。石家庄市文旅局于 2026-01-19 发布市级名录。地图现有 5A 372、4A 210、3A 197、2A 29、1A 6 条。名录原始来源：[浙江](https://ct.zj.gov.cn/art/2025/1/21/art_1229678763_5447295.html)、[辽宁](https://whly.ln.gov.cn/whly/wlzt/sjly/ajjq/2026010617062543557/index.shtml)、[山东](http://whhly.shandong.gov.cn/art/2026/1/1/art_100554_10354829.html?xxgkhide=1)、[福建](https://wlt.fujian.gov.cn/zwgk/sjfb/cgcx/AJJQ/)、[西藏](https://wlt.xizang.gov.cn/zwgk_69/gkml/ggfw/202510/t20251023_505529.html)、[石家庄](https://wglj.sjz.gov.cn/columns/78ae016a-9b7c-4e84-9855-358e950c4b6b/201909/29/e180a7a4-1769-4748-b305-ad6cea23d762.html)。
- 双语介绍链接来自 Wikidata 的实际站点链接、中文维基百科 API 返回的对应条目，以及 Lore Routes 已发布的 sitemap `hreflang` 和页面语言链接。373 个原始 5A 点位均已找到中文和英文介绍链接，并补充了常见城市的英文名称。

数据并非完整的全国旅游景点清单，也未逐项核验最新评级、入口或开放情况。支持 **5A、4A、3A、2A、1A**，并提供“已收录 A 级景区”和“未记录 A 级”筛选。评级仅来自有日期的官方名录与原始 5A 数据，不推断游客星评分，不向景区内部的山峰、亭子、观景点或步道继承评级。较旧的省级名录不会覆盖较新的 5A 记录；详情显示评级日期和官方出处。未找到可靠坐标的官方记录保留在核对表中，不会生成地图点位。

运城关公故里文化旅游景区的上游汇编记录与后来发布的[文化和旅游部拟评公示](https://zwgk.mct.gov.cn/zfxxgkml/zykf/202611/t20261105_967575.html)有时间冲突。当前发布补丁保留地点和公示来源，暂缓采用汇编的 5A 评级。可筛选的 A 级记录为 814 条，其中 372 条为 5A。复核决定与别名见[审核记录](../scripts/data/search-and-rating-review.json)。

5A 名录中有 77 条原坐标标注来自 OpenStreetMap。逐条比对景区名称、行政区和范围后，广州长隆、蜈支洲岛、景德镇古窑、长影世纪城和伪满皇宫博物院改用 Wikidata 的 WGS 84 代表坐标，详情可打开对应的固定修订。核对表保留 Wikidata 项目、P625 声明与原始精度字段。其余 72 条保留上游坐标及待核原因，包含八里沟等由多个游览区组成的景区。改动只涉及坐标与坐标来源字段。[逐条核对记录](../scripts/data/5a-coordinate-review.json)

山峰点位不表示可通行的登山路线；OSM 步道长度来自地图几何，相连同名分段合并，但仍标记为分段，不能据此推断完整行程。其他来源的步道点只有位置和名称，不会编造长度或完整路线。坐标表示代表位置，不是地点边界或入口。原始数据中的人工近似坐标继续在详情中标记。

新数据用 OSM 行政区多边形、Wikidata 上级行政区身份确定省市，缺失时使用 geoBoundaries 公共领域边界作为归属回退；地图上的地区定位范围不参与归属判断。这些边界不作为官方边界绘制。身份或坐标无法可靠归属的 1,876 条候选记录已隔离，未导入；另排除 4 条只有岩石编号或落石事件描述的地图注记。通过同一 OSM 身份、可信实体和同名近邻去重，保留景区内独立命名的山峰、寺庙、观景点与路径。

OSM 导入审核见 `public/data/data-audit.json`；本次扩充与评级匹配审核见 `public/data/expansion-audit.json`，全部官方记录及匹配状态见 `public/data/ratings-catalog.json`。去重映射分别保存在 `osm-deduplication.json` 和 `additional-deduplication.json`。没有明确数据再利用许可的 GitHub 地点/轨迹库未导入；需要账号签名或缺少可用坐标的政府接口未强行拼接。全国覆盖的详细程度取决于公开来源，各地数量存在差异。

## 29 个待核地点的复查结果（2026-12-20）

两轮复查共恢复 17 个地图标点，仍有 12 条待核。第一轮恢复 15 个，第二轮从余下的 14 个中确认了里港河滨公园和满州溪仔口。200,197 个 ID 全部保留，814 条评级未变。9 个旧 ID 关联到已有地点，其中 5 个原先出现在默认旅行视图，去重后该视图从 71,007 条减至 71,002 条。全库累计有 144 个旧 ID 关联主条目。

| 恢复标点的地点 | 核对依据 |
| --- | --- |
| 武陵山大裂谷景区 | [重庆市政府](https://www.cq.gov.cn/zjcq/cycq/zmjd/zqaaaaajjq/202606/t20260604_15729049.html)确认景区身份，采用[涪陵指南](https://en.wikivoyage.org/w/index.php?oldid=5389593)中峡谷条目的北纬 29.49684°、东经 107.567556°，已核对涪陵区边界。 |
| 泗洪洪泽湖湿地景区 | 对照[文旅部资料](https://sjfw.mct.gov.cn/site/dataservice/culdetails?curId=10&id=34876)和[宿迁指南](https://en.wikivoyage.org/w/index.php?oldid=5248759)，湿地景区代表点为北纬 33.2474°、东经 118.32896°，位于泗洪县。 |
| 西湖渡假村、台东海滨公园、三仙台、台南黄金海岸、南横天池 | 按[观光开放数据](https://data.gov.tw/dataset/7777)中的景点编号、名称和坐标逐项比对。南横天池与长青祠的合列记录采用天池代表点。 |
| 东港镇镇海公园、合欢山武岭、垦丁白沙湾、南湾、笠顶山、北大武山、大汉山 | 与七个具名 OpenStreetMap 节点或封闭面对应。北大武山保留含“万峦”的旧名供检索，地点归属只列到县。 |
| 屏东万安亲水公园 | 与已有的泰武乡同名 Overture 公园关联。附近农庄另保留原记录。 |
| 里港河滨公园 | [施旅行的实地记录](https://yingtingshih.com/2021-11-14-4073/)将两个名称并列，地址在里港乡过江路。关联[阿里港河堤公园](https://www.openstreetmap.org/way/750961253)，沿用公园面内的代表点，北纬 22.785458°、东经 120.4940909°。 |
| 满州溪仔口 | [国家公园季刊](https://www.taiwan.nps.gov.tw/home/zh-tw/quarterly/32564/9809.html)将海湾定位在满州乡里德村的溪仔口溪出海口。[溪流末端](https://www.openstreetmap.org/way/342964389)与[海岸线](https://www.openstreetmap.org/way/9410681)共用[节点 2066548966](https://www.openstreetmap.org/node/2066548966)，北纬 22.012501°、东经 120.8777313°。该点恰在乡界和县界上，仅用来辨认海湾。 |

另用 Overture Places 2026-12-16.0 的一个分区交叉检查 10 个原始 ID，按范围查询返回 9 条。8 条地址仍指向高雄，贺兰山岩画的地址仅到银川市，均未采用。南平站未在本次范围内命中，不能据此推断已撤站。分区对象地址、SQL、参数和签名见[数据台账](../data-records/inventory.json)。网站继续保留原始地点的来源版本。

仍待核的 12 条可以搜索、收藏和分享。详情页有[中英文说明](../src/data/coordinate-notes.json)，不使用原坐标标点、计算距离、连线、导航或导出。

- 南靖土楼、伏牛山老界岭与恐龙遗迹园、尧山与中原大佛各有多个游览点。详情页可分别打开田螺坑土楼群、河坑土楼群、怀远楼、老界岭、西峡恐龙遗迹园、尧山风景区和中原大佛。七个地点沿用各自的 ID 和坐标，不继承联合景区评级。
- 台东大武海岸线涉及一段海岸。大明山、贺兰山岩画、阿里山、垦丁、大鹏湾湿地公园，以及同时提到万安清水公园与多阿隆农庄的条目，都无法唯一确定对象。
- 大鹏湾南平站和那玛夏山峰缺少可核实的位置资料。

[逐条复核表](../scripts/data/coordinate-followup.json)保留旧点、判断依据、替换点和主条目 ID。观光资料快照日期为 2026-10-03，OSM 提取日期为 2026-10-02。两篇维基导游分别记录修订号和修订时间，下载时间另见数据台账。具备原始缓存时可运行 `npm run data:review -- --point-evidence` 离线核对并重建快照。所有恢复标点均为代表位置，不能据此确定入口或通行路线。

## 景区坐标与城市指南首轮复核（2026-12-20）

对照前一版，200,192 个旧 ID 均可查到，海口新增 5 处。默认旅行视图从 71,002 条增至 71,007 条，双语简介从 1,680 条增至 1,691 条，评级仍为 814 条。位置待核从 25 条增至 29 条。边城镇恢复标点，另有 5 条暂停标点。位置待核的地点仍可搜索、收藏和分享。

使用 `node scripts/release-coverage.mjs dist --summary` 按发布分片中的 ID 复算。独立地点类（site）42,327 → 42,332，细地点（spot）150,102，步道类（trail）7,763。步道类含 5,513 条分段、1,607 条标为路线的记录和 643 条未注明这两种类型的记录。路线标记不保证完整或可通行。独立地点类是目录分类，同一实体的旧 ID 仍可能各占一条。已明确关联主条目的旧记录从 132 条增至 135 条。[景区内看点](../src/data/outing-groups.json)只统计有上级和关系来源的 9 组、17 个 ID，已包含在上述分类中。

### 核对依据与取舍

先用缓存的行政区多边形比对代表点，再逐条核读重点地名。跨行政区的山系、边界地物和联合景区不能单凭落点改省市。下表坐标按北纬、东经排列，保留原始值与完整来源的[复核表](../scripts/data/location-review.json)另列中英文别名和待核原因。

| 地点 ID | 原记录与本次决定 | 核对依据 |
| --- | --- | --- |
| `taihang-mountains` | 36.994167, 113.927778 落在河北邢台。改用 35.9577393, 113.5548963，原景区面 ID 仍可打开。 | [长治市八泉峡资料](https://www.changzhi.gov.cn/xwzx/jrzz/202501/t20250123_3010889.shtml)与[壶关县景区面](https://www.openstreetmap.org/way/1197614528) |
| `hukou-waterfalls-shaanxi-huang-he-hu-kou-pu-bu-lv`、`hukou-waterfalls-shanxi-huang-he-hu-kou-pu-bu-lv` | 两个 ID 原来共用 36.14883, 110.44394。延安一侧改用 36.1186381, 110.4485468，临汾一侧改用 36.1344924, 110.4453013。直线距离不能说明两岸之间如何通行。 | [文旅部名录](https://sjfw.mct.gov.cn/site/dataservice/rural?type=10)合列两个城市，地图分别采用[陕西岸](https://www.openstreetmap.org/way/1429104877)和[山西岸](https://www.openstreetmap.org/way/1427835145)的景区面 |
| `heavenly-lake-of-tianshan-scenic-area` | 42.035, 80.125556 落在阿克苏地区。改用阜康天池湖面 43.8847505, 88.1319749。湖泊 ID 保持独立、无评级。 | [新疆维吾尔自治区政府](https://www.xinjiang.gov.cn/xinjiang/lyjg/201912/f74fa70bcf1c4d14ae3439fa3ba508bc.shtml)与[天池湖面](https://www.openstreetmap.org/way/261159583) |
| `overture-50547d5f-5a30-4ad1-a4c1-b6ddf9ff79a7` | 原点 28.5050373, 109.2685242 在秀山。沿用花垣县归属，改用镇区 28.5047819, 109.2747069。旧版重庆分片继续禁用标点。 | [湖南省民宗委](https://mzw.hunan.gov.cn/mzw/ztzl/tjjb/sfjy/201809/t20180926_5103142.html)与[镇区节点](https://www.openstreetmap.org/node/2167042542)的茶峒旧名吻合。新点在湖南、湘西和花垣县三个 OSM 面内。2019 年 geoBoundaries 省界仍判为贵州，本次采用有区县身份和旧名的镇区记录。 |
| `wuling-mountains` | 旧点 27.9025, 108.742778 落在贵州。[重庆市政府资料](https://www.cq.gov.cn/zjcq/cycq/zmjd/zqaaaaajjq/202606/t20260604_15729049.html)确认景区在涪陵。 | 首轮保留待核状态，随后按涪陵指南恢复峡谷标点。 |

以上位置均为代表点。未核实入口。泗洪洪泽湖湿地、伏牛山老界岭与恐龙遗迹园、尧山与中原大佛、南靖土楼四个景区的旧点落在其他城市。自然保护区、单个游览区或单栋土楼无法代表相应景区，首轮暂缓标点，后续已恢复泗洪洪泽湖湿地标点。银川兴庆区的同名岩画点与贺兰口相隔约 38 公里，身份待核，未与遗址公园合并。

### 城市指南与离线复核

复查 [11 月留下的 12 条指南候选](../scripts/data/destinations-2026-11.json)，其中 5 条新增、2 条匹配已有 ID、5 条待核。新增地点的代表点都来自[维基导游海口修订 5403545](https://en.wikivoyage.org/w/index.php?oldid=5403545)。下表列出身份和位置的交叉核对依据。

| 新增地点与 ID | 复核结果 |
| --- | --- |
| 丘浚故居 `wikivoyage-qiu-jun-residence` | [海口市保护项目范围](https://ggzy.haikou.gov.cn/xiangmu/66239)与指南地址相符。与附近的海瑞故居分列。 |
| 琼崖红军云龙改编旧址 `wikivoyage-yunlong-reorganization` | [国务院遗址名录](https://tyjrswj.beijing.gov.cn/fwzl/bjjn/201912/t20191206_874545.html)载明旧址在琼山区云龙墟。 |
| 西天庙 `wikivoyage-xitian-temple` | [海南日报](https://news.hndaily.cn/html/2015-08/03/content_20_1.htm)载明义兴街 75 号。[海口市项目公告](https://ggzy.haikou.gov.cn/gonggao/82967)分别列出西天庙和[武圣庙](https://www.openstreetmap.org/node/14024249186)。两点相距约 74 米。 |
| 海南省规划展览馆 `wikivoyage-hainan-planning-exhibition-hall` | 指南中的国兴大道 9 号及会展楼西侧附楼与[项目公告](https://ggzy.haikou.gov.cn/news/detailNoticePre/1_43_86072)相符。指南正文写琼山区，公告与[区界](https://www.openstreetmap.org/relation/5402054)均指向美兰区，采用美兰区。[展厅介绍依据](https://hnca.miit.gov.cn/xwdt/jgdj/art/2026/art_1479eedb97a646c1a256f9f4088a85cf.html) |
| 海南省图书馆 `wikivoyage-hainan-provincial-library` | 指南点在[同名图书馆范围](https://www.openstreetmap.org/way/502352378)内。[海南日报](https://news.hndaily.cn/html/2025-12/15/content_58478_19130699.htm)报道了主楼展厅 2025 年的东坡金石拓片展。简介只记往届展览。 |

西海岸带状公园和[贺兰口岩画](https://www.mct.gov.cn/wlbphone/wlbydd/xxfb/qglb/nx/202405/t20240508_952727.html)的指南点分别落在 [海口公园面](https://www.openstreetmap.org/way/1235194359)和[贺兰山岩画遗址公园面](https://www.openstreetmap.org/way/687881233)内，关联已有 ID。[银川指南修订 5424961](https://en.wikivoyage.org/w/index.php?oldid=5424961)另列出贺兰口遗址公园的地址。

观山湖公园、弘福寺、南江大峡谷和鸣翠湖国家湿地公园仍缺少能解释指南点差异的范围证据。海口泰迪熊博物馆见于[观澜湖项目名单](https://news.hndaily.cn/h5/html5/2024-08/09/content_58476_17698690.htm)，[旅行平台](https://you.ctrip.com/sight/haikou37/1976005.html)曾标示暂停营业。尚未核实场馆位置和恢复情况，暂缓收录。

运行 `npm run data:review` 可重放核准决定。保有原始缓存和 Python 导入环境时，运行 `npm run data:review -- --location-evidence` 可离线检查指南修订号、地址和坐标，复核边城镇节点、6 个具名闭合面、海口市区边界、图书馆范围和相邻参照物。[脚本](../scripts/review-location-evidence.py)会先检查输入哈希，详细记录只写入本地台账。位置与评级分开验证，来源网页只抽查实际可达性。

## 台湾地点的区乡镇查询（2026-12-20）

台湾省的 56,864 条地点记录原先都缺区乡镇名。这次为其中 30,916 条补上了地名，涵盖 21 个县市。地点总数、ID、坐标、评级均未改变。区乡镇只标明代表点所在位置，查不到结果不代表当地没有景点。

处理范围限于 38,657 条 OpenStreetMap 记录。使用[同一份 Geofabrik 提取文件](https://download.geofabrik.de/asia/taiwan.html)，源快照为 2026-10-02 20:21:34 UTC，下载时间为 2026-10-03 17:33:49 UTC。依据县市关系列出的直属子区划判断归属。市下取区，县下取乡、镇、市。只取现有县市与边界相符、同时落在唯一一对完整父子边界内的代表点。其他来源保持原样。

下列 7,741 条 OSM 记录保留空白。高雄市、旗津区边界未能从快照中完整还原，未根据其他来源的城市补充字段反推区名。

| 暂缓原因 | 条数 |
| --- | ---: |
| 步道 | 4,170 |
| 原始 OSM 地点记录中缺县市名 | 2,696 |
| 与边界相距不超过 0.0001 度 | 855 |
| 找不到匹配的子区划 | 16 |
| 多个边界同时命中 | 4 |

抽查同名区时，[台北 101 观景台](https://travel.taipei/zh-tw/attraction/details/217)对应[台北市信义区](https://www.openstreetmap.org/relation/2881027)，[灵泉禅寺](https://www.klsy.klcg.gov.tw/tw/klsy/1229-96278.html)对应[基隆市信义区](https://www.openstreetmap.org/relation/3585236)。这两处核对了当地公开资料，其余为程序比对。

本次匹配的 329 个区乡镇都有 OSM 的 `name:en`。台北的信义区写作 Xinyi District，基隆的写作 Xinyi，沿用各自的来源拼法。全国索引按省、县市及区乡镇三级存放英文对照表。构建时逐条还原英文名，若同一组有冲突或会给原本没有英文名的地点添上译名，就停止写入。未用自动翻译补齐其他来源。

保有原始缓存和 Python 导入环境时，运行 `npm run data:review -- --osm-subareas` 可离线重做[空间匹配](../scripts/osm_subareas.py)和[写入核对](../scripts/apply-osm-subareas.mjs)。OSM 派生库按 ODbL 1.0 发布，`osm-places.json.gz` 中的 `district_osm_id` 是该快照的区乡镇关系编号。逐条原值、新值、关系版本和暂缓原因只写入本地台账。日常构建和测试沿用压缩快照。

## 本轮补充与待核项（2026-12-12）

[各地区覆盖表](review-2026-12-12/coverage.tsv)按地点 ID 计数。同一地点可属于多个类别，直接求和各类别会重复计数。详见[实测与截图](review-2026-12-12/results.md)。

### 按城市找不到的地点

从基线 `c7f09ba` 找到 7,686 条缺城市的记录。按旧 ID 补齐 6,330 条中英文地区归属，缺失量减少 82.4%。仍有 1,339 条国内记录和 17 条海外记录留空。全库地点总数、原有非空城市和坐标数值都没有改变。

| 地区 | 补入 | 地区 | 补入 |
| --- | ---: | --- | ---: |
| 台湾 | 4,486 | 福建 | 680 |
| 澳门 | 467 | 海南 | 346 |
| 湖北 | 254 | 新疆 | 59 |
| 香港 | 22 | 河南 | 13 |
| 河北 | 1 | 江苏 | 1 |
| 山东 | 1 | 合计 | 6,330 |

高雄市原来只有 1 条能按城市查到。补入 4,470 条后，默认旅行视图显示 1,729 条，展开另有 2,742 条细地点。两个本地 OSM 提取文件的快照均为 2026-10-02 20:21:34 UTC。高雄市和下属区的关系各缺少同一条外环线 `654482084`。只用现有线段已闭合的多边形，要求代表点同时位于高雄市和唯一一个下属区的内部。没有用直线封口，也没有按最近城市分配。省直管单位要求原区县字段吻合，步道另核对整段几何。澳门半岛和路氹填海区沿用旅行分组含义，不能当作新设行政市。

6,416 条空间候选中另有 86 条未通过交叉核对。52 条需确认是否为旅行地点，11 条有地区或范围疑问，纱帽岭的 GeoNames 二级代码指向儋州，另 22 条存在名称与点位冲突。最后这 22 条连同此前的武陵山大裂谷、花垣县边城镇共 24 条标为坐标待核。例如台东海滨公园原坐标落在高雄市，当时暂停标点，后续已按观光资料更正。现有 Overture 查询只保留了名称、坐标、类别、置信度等字段，无法核对街道地址。另有 1,196 条找不到可核实的分组。完整原因数和撤回的候选见[城市复核表](../scripts/data/city-gaps.json)。

### 评级、别名与介绍

本次确认 19 条政府名录与已有 ID 的对应关系。大连森林动物园、北陵公园、中国闽台缘博物馆等 9 个景区新增有出处及日期的 4A 评级。另 10 条保留既有 5A 及日期。名录只给到月份时按月份记录。4 组有独立点与园区面的对象另做空间核验，内部点保留独立 ID 和原评级状态。未对应的 3,112 条中，3,070 条缺少确认的主体，25 条存在同名歧义，15 条不能确认获评范围，1 条仅有简称相符，1 条的中英文名称指向不同对象。它们不能直接计作缺少的景点。

发布前又核查了大明山。[浙江省名录](https://ct.zj.gov.cn/art/2025/1/21/art_1229678763_5447295.html)列的是大明山景区，4A 记录保留在名录中。[原地图节点](https://www.openstreetmap.org/node/4171015213)在本地快照中中文名为“大明山风景区”，英文名为“Daming Mountain Scenic Area Ticket Office”。[复核决定](../scripts/data/rating-subject-holds.json)保留原 ID 和来源坐标，暂停把评级赋给该点，也暂停标点、计算距离和提供导航。加上这一处，共 25 个地点的位置待核实。见[本次发布的地区统计](review-2026-12-12/coverage-followup.tsv)和[仍缺游览介绍的 339 个已评级地点](review-2026-12-12/missing-rated-followup.tsv)。

- 对照文旅部已有名录，给 91 个 5A 主体补入 136 个名称写法，暂缓 7 组存在冲突的别名。另在主题中按 ID 和中文名核实 28 个英文别名。连同本次评级所用的名录全称，共有 136 个地点增加 183 个不重复的别名。主名称和旧别名均保留。
- 逐条对照已保存的维基百科修订，补中文简介 31 条、英文简介 40 条。均保留原文语言、版本链接、署名、译写者和 CC BY-SA 4.0 许可。天生三桥、中华恐龙园的英文摘录去掉有问题的尾句，原始来源仍留在缓存中。主题面板补齐 80 个成员以前未展示的 88 个现成介绍链接。普通地点的介绍链接覆盖数不变。
- [逐项依据](../scripts/data/coverage-review-2026-12.json)记录名录行、取舍理由、来源版本和摘录校验值。没有生成推测的英文网址、入口位置、游客评分或开放信息。

### 追加核对的 17 个已评级景点

从[原先缺介绍的 356 个已评级地点](review-2026-12-12/missing-rated-release.tsv)中，给浙江 7 个、山东 6 个、辽宁 4 个补上中英文介绍。来源是台账里 11 份已有响应，涉及维基百科和维基导游的 15 个修订版本。逐条核对名录主体、地点 ID、行政区、原有坐标和原文。中英文改写都保留编者、固定修订链接和 CC BY-SA 4.0 许可。没有新增地点、评级或坐标，也没有把介绍一座城市的网页当成具体景区的指南。

[核对清单](../scripts/data/rated-visitor-profiles.json)同时保留 4 个暂缓案例。鸭绿江断桥的介绍只覆盖单个景点，无法概括鸭绿江风景名胜区。其余 3 处涉及场馆身份不明、文章缺少可用描述或遗址和园区范围不同。重放时，[处理脚本](../scripts/lib/rated-visitor-profiles.mjs)会校验现有原始响应的哈希、页面版本、原文片段和地点字段，遇到冲突停止写入。

### 如何复核

`npm run data:review` 使用[核准记录](../scripts/lib/reviewed-gaps.mjs)重放决定，遇到 ID、来源、坐标或正文与预期不一致时中止。日常开发只需离线还原快照。需要复算几何证据时，在保有基线 Git 对象、台账内原始缓存、zstd 及 Python 导入环境（含 osmium、Shapely）的机器上运行 `npm run data:review -- --coverage-evidence`。该命令调用[城市核对](../scripts/review-city-gaps.py)和[园区核对](../scripts/review-rating-geometry.py)，记录输入哈希和审批依据，不会重新下载旅行数据。

处理规则见[台账](../data-records/pipeline.json)。本机审核明细保存在 `.cache/additional/city-gaps-audit.json` 和 `.cache/additional/rating-geometry-audit.json`。快照日期、实际抓取时间和本轮处理时间各自保留，历史抓取时间未知的仍为空。原始缓存与详细日志均不进入网站目录。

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

- 万佛湖保留原 ID，通过独立补充字段引用同名 OSM 景区面的代表点。网站注明原对象与 ODbL，原始 5A 来源文件仍保存上游坐标。武陵山大裂谷在重庆涪陵，原始点偏到贵州，保留原 ID，后续已按涪陵指南更正代表点。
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
