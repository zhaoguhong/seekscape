# 参与贡献

欢迎改进地图体验、移动端、无障碍、翻译和数据质量。较大的功能或架构调整请先通过 Issue 说明问题与方案。

## 开发与验证

使用 Node.js 24.x，运行 `npm ci` 和 `npm run dev`。首次启动、测试和构建都会离线还原仓库中的压缩快照。数据改动提交 `data-snapshot/` 中变更的压缩包与清单，并带上相关来源、审核和台账文件。[快照维护方法](docs/data.md#源码中的压缩快照)

修改应用代码或数据模型后，按以下顺序检查。

```sh
npm audit --audit-level=high
npm run lint
npm test
npm run licenses:check
npm run build
npm run verify:dist
node scripts/release-coverage.mjs dist --check-docs
```

端到端测试会在本机 4196 端口预览刚才的生产构建。首次使用先执行 `npx playwright install chromium webkit`，随后运行 `npm run test:e2e`。本机已有 Chrome 时，也可安装 WebKit 后指定 `PLAYWRIGHT_CHROMIUM_CHANNEL=chrome npm run test:e2e`。两套测试分别使用桌面 Chromium 和触屏尺寸 WebKit。自动测试中会替换外部地图请求，地图改动另用 `npm run preview` 检查真实底图和署名。

文档修改检查内容、相对链接和截图即可。界面修改请检查桌面与手机，以及中英文切换。保持现有组件、类型和加载方式，避免无关重构。Git 提交消息使用英文。

更新运行依赖后执行 `npm run licenses:generate`，将声明文件的变化一同提交。脚本只读取本地依赖，不联网。Python 来源记录测试使用导入虚拟环境中的 `python -m unittest discover -s scripts -p 'test_*.py'`；详见 `scripts/requirements-import.txt`。

## 数据贡献

提交地点纠错时，请提供地点 ID 或分享链接、问题、来源网址及快照日期；坐标纠错需说明坐标表示的是入口、代表位置还是具体地物。不要提交个人行程、私人备注或密钥。

- 保留全部 34 个地区，并使用一致的处理规则；保留已有地点 ID。
- 评级必须有可靠来源及日期，区分景区等级和来源置信度；不编造星评分，不向内部点位继承景区评级。
- 不根据坐标或步道记录推断入口、完整路线、通行性、票价或开放时间。
- 引入数据前确认再利用许可；提供实际中英文来源链接，不猜测翻译地址。
- 下载前检查 `data-records/README.md` 和 `inventory.json`，优先复用有效缓存；获取数据使用统一的 provenance 工具。
- 保留可执行导入脚本、去重映射、排除原因和未解决记录；更新来源与清洗规则。数据变更后运行 `npm run data:records`，不自动重新抓取。
- 原始响应、缓存、历史事件和详细日志保留在本机，不放入 `public/` 或 Git。不要改写不可变的历史记录，也不要把处理时间当作抓取时间。

详细规则见 [AGENTS.md](AGENTS.md)、[数据说明](docs/data.md)和[本地台账](data-records/README.md)。PR 应说明改动原因、验证结果与仍未核实的来源问题。

## 授权与交流

提交原创代码或文档表示你有权贡献，并同意按项目 MIT 许可发布；第三方数据继续遵守其原许可，应明确来源和授权。请尊重其他贡献者，围绕可复现问题和证据讨论。安全漏洞请遵循 [SECURITY.md](SECURITY.md)。
