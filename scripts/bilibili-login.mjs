import { setupAuthentication } from '@xzxzzx/bilibili-mcp/dist/cli.js';
console.log('B站后台连接：按回车选择扫码登录，用手机B站App扫码并确认。');
console.log('登录仅保存在本机，完成后回到网页点击“检查连接”。无需复制Cookie。');
const success=await setupAuthentication();
console.log(success?'配置已完成，请回网页检查连接。':'未完成登录，可关闭此窗口后重试。');
process.exitCode=success?0:1;
