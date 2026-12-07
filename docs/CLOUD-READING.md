# Cloudflare Workers 手机阅读站（可选）

本项目可以把每日简报发布到你自己的 Cloudflare Workers 地址。手机端支持阅读、反馈与兴趣设置；Windows 电脑仍负责发现内容、调用 DeepSeek、筛选和翻译，默认每3天21:00（上海时区）更新一次。电脑关机时，已发布内容仍可查看，新的简报要等电脑生成并上传。

## 首次部署

1. 在本机完成安装、`pnpm setup` 和 DeepSeek API Key 配置，并至少生成一份简报。
2. 使用自己的 Cloudflare 账号登录：`pnpm cloud:login`。
3. 检查 `cloud/wrangler.jsonc` 中的 Workers 名称。需在 Cloudflare 账号中启用 `workers.dev` 子域名。
4. 执行 `pnpm cloud:deploy`。部署工具会创建独立的访问密钥、设置 Workers secrets、上传当前简报，并在 Windows 登录项中配置后台运行。
5. 私人阅读入口与二维码写入 `.runtime/固定手机入口.html`。该文件包含访问凭证，不要公开或提交。

之后，生成新简报时会自动同步；也可执行 `pnpm cloud:publish` 手动上传。网页反馈会保存在你的 Cloudflare Durable Object 中，并在电脑下次同步时取回。

Workers 和 Durable Object 的计费、区域、保留与可用性由你的 Cloudflare 账号计划决定。部署前请检查 Cloudflare 当前条款及价格。此流程不会替用户注册账号或启用付费计划。

## 数据与访问控制

- Cloudflare 中保存已发布简报、阅读所需的中文译文，以及手机端反馈、兴趣调整和新分支决定。
- API Key、B 站和小红书登录态、本地收藏样本、图片文件路径不会上传。
- 私人入口包含访问凭证；持有完整入口的人可以阅读并提交反馈。丢失后应轮换 Workers secrets 并重新部署/分发入口。
- 本机与云端的密钥和运行状态均在 `.runtime/`，由 Git 忽略。

## 故障处理

- 部署前确保 `pnpm install` 已完成，且 `cloud/wrangler.jsonc` 的 Worker 名称在该账号中可用。
- 若云端仍显示旧内容，先检查网页“同步状态”，再运行 `pnpm cloud:publish`。
- Windows 登录自启动只有在用户登录且电脑联网后工作，不会在关机时生成内容。
- 上传失败会保留本地简报和云端上一份已发布简报；先修复账号或网络问题，再重试。

实现位于 `cloud/worker.ts` 和 `src/cloud-sync.ts`。Worker 只开放认证阅读与反馈接口，不开放生成、平台登录或模型密钥读取。
