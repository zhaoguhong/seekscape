# Git Commit Messages

All Git commit messages must be written in English.

# Project

Seekscape（寻境）是发现中国旅行目的地的地图网站。技术栈为 React、TypeScript、Vite、Tailwind CSS 和 MapLibre GL JS；地图使用 OpenFreeMap，地点数据随静态网站发布。

# Product Requirements

- 完整保留中国 34 个省级行政区入口，包括香港、澳门、台湾，使用一致的数据处理规则。
- 同时支持电脑和手机；界面默认中文，可切换英文并保存语言选择。介绍链接优先使用当前语言的真实来源，不猜测翻译页地址。
- 收藏保存在浏览器 localStorage。更新数据时保留已有地点 ID，避免破坏收藏和分享链接。
- 保持最小版本的纯前端架构，使用免费、可复用的数据与服务；不要自行引入付费地图、必须申请的密钥或后端。
- 评级必须有可靠来源及日期，区分景区 A 级、其他分类与来源置信度；不编造游客星评分，不向景区内部的山峰、亭子或步道继承评级。
- 坐标和步道记录不代表入口、完整路线或可通行性；未经来源证实，不推断开放时间、票价和交通条件。

# Development

- 优先沿用现有组件、类型、双语文案和数据加载方式，避免无关重构。
- 本地开发使用 `npm run dev`。应用代码或数据模型变更后，运行适用的 `npm test` 与 `npm run build`；文档修改只需检查内容及链接。
- 构建、测试和日常开发不应自动重新抓取数据；数据更新通过明确的 `npm run data:*` 命令执行。
- 完成后用中文简要说明修改、验证结果及尚未解决的问题。

# Data Acquisition and Provenance

- Before downloading travel data, inspect `data-records/README.md` and `data-records/inventory.json` for existing raw files and usable snapshots. Reuse a matching validated cache by default; refresh only when the task calls for new source data or the cache is missing/invalid.
- Use `scripts/lib/provenance.mjs` (`recorder.acquire`) for Node downloads or `scripts/data_provenance.py` (`download`) for Python requests. Preserve the exact URL/query, actual acquisition time, local path, source version and license; register new sources in `data-records/sources.json`.
- Record remote range queries as selected query results, retaining SQL, parameters, object URL, release and query signature. Do not call them full raw downloads.
- For cleaning/import work, retain an executable script, describe inputs/outputs and cleaning rules in `data-records/pipeline.json`, and run it with `recorder.runStep` or the standard `npm run data:*` commands. Keep deduplication mappings, rejection reasons and unresolved entities for review.
- Preserve acquisition and audit versions. Do not rewrite immutable history, replace a fetch timestamp with a cache-hit/processing time, or invent missing historical timestamps. Clearly distinguish source snapshot dates, download dates, local modification dates and processing dates.
- Commit compressed inputs and checksums in `data-snapshot/`. Keep plain source notices, licenses, metadata and audits in `data-snapshot/static/`. The entire `public/data/` directory is a local working copy. Restore website data offline with `npm run data:restore`; after manual data updates validate and repack with `npm run data:pack`.
- After adding or updating local data, run `npm run data:records` to update the index without refetching. Raw caches, snapshots and detailed logs are local artifacts and must not be added to the website's `public/` directory.
