# Sweet Tree · 每日内容推荐

Sweet Tree 是一个可本地运行的个人内容策展工具。它从 RSS、网页、B 站和小红书发现内容，尝试获取文章正文、视频字幕或图文素材，再用 Pi Agent 与 DeepSeek 进行筛选，并在网页中展示推荐理由和原文链接。读者可以直接反馈，逐步校准兴趣。

项目支持 Windows，手机页面可通过本机网络或自行配置的托管入口访问。采集平台、模型和托管服务的可用性取决于各自账号、接口与网络环境。

## 环境要求

- Windows 10/11
- Node.js 24 或更新版本
- pnpm
- DeepSeek API Key
- 如需 B 站/小红书内容：可登录的对应账号；连接器首次使用会在网页中显示登录二维码

## 安装与启动

```powershell
git clone https://github.com/fshanhuan/sweet-tree.git
cd sweet-tree
pnpm install
pnpm setup
```

设置 `DEEPSEEK_API_KEY` 为当前 Windows 用户的环境变量，然后重新打开终端。可在 Windows「编辑账户的环境变量」中新增该变量；也可在 PowerShell 使用 `setx DEEPSEEK_API_KEY "你的密钥"`，之后新开的终端和服务会读取它。不要把密钥写进项目文件、提交记录或聊天。

双击 `启动网页.cmd`，或运行：

```powershell
pnpm web
```

浏览器打开 <http://127.0.0.1:4783>。首次使用，在“我的兴趣”里添加感兴趣的主题，再按页面提示连接平台账号。网页默认只监听本机地址。若先想生成简报而不运行网页，可执行 `pnpm start generate`。

平台开关及每次搜索数量可在本地 `bilibili.json` 与 `xiaohongshu.json` 调整；来源列表在 `sources.json`。这些本机配置和反馈数据不会提交到仓库。

## 每日运行与手机访问

自动计划默认每隔3天于上海时区21:00生成，从上次完成简报的日期计算。到期时电脑未开机，会在之后开机并运行服务的晚间21:00后补生成；手动生成仍可随时使用。DeepSeek 当前工作日北京时间 09:00–12:00 与 14:00–18:00 为高峰价，其他时段和周末为错峰价；价格会调整，请查看[官方价格页](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)。普通启动、生成、反馈、数据初始化命令：

```powershell
pnpm web
pnpm start generate
pnpm start feedback <推荐ID> more
pnpm setup
```

默认网页只供本机访问。手机适配不等于公网托管；如需异地访问，可自行配置 Cloudflare Workers，先阅读 [云端部署说明](docs/CLOUD-READING.md)。云端需要单独的 Cloudflare 账号和密钥配置，不能使用项目作者的私人入口。

## 开发

```powershell
pnpm check
pnpm test
```

目录说明：`src/` 推荐、读取与反馈逻辑；`web/` 网页；`cloud/` 可选云端阅读服务；`scripts/` 本地初始化与启动脚本；`sources.json` 来源清单。

## 隐私与边界

- 兴趣、反馈、推荐历史、平台登录状态、API 密钥和生成结果保存在本机，均由 `.gitignore` 排除。
- 为筛选内容，程序会把兴趣偏好及候选正文、字幕或图文内容发送给配置的 DeepSeek API。不要启用你无权处理的内容。
- B 站和小红书通过本机连接器读取可访问内容。需要用户登录，登录状态可能过期；平台改版也可能造成连接器失效。
- 模型给出的判断和引用可供复核，不构成独立事实核验。媒体内容是否能完整获取取决于来源。
- Cloudflare 是可选部署方式。部署时会把选中简报及为手机阅读所需的译文存到你自己的 Cloudflare 账号空间；账号托管方仍适用其服务条款。

## 项目状态

当前项目以个人自托管使用为主。尚未提供跨平台一键安装器、正式支持承诺或授权许可证。仓库暂不附带开源许可证；在添加许可证前，请先确认你希望采用的授权条款及第三方依赖各自的许可证。
