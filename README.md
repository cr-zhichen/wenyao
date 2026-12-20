# 问爻

问爻是一个在浏览器中运行的六爻起卦网页工具，通过三维物理模拟抛掷三枚铜钱，连续摇卦六次后自动排出本卦与变卦，展示完整《周易》卦辞、爻辞、白话译文以及首抛时间。成卦后支持在线 AI 解卦，也可一键复制结构化提示词粘贴到常用 AI 工具自行解读；往期起卦与解卦记录保存在本地浏览器供随时回看。

在线访问：<https://wenyao.ccrui.dev>

## 界面预览

<p align="center">
  <a href="docs/screenshots/divination.png"><img alt="问爻起卦界面" src="docs/screenshots/divination.png" width="49%"></a>
  <a href="docs/screenshots/result.png"><img alt="问爻成卦结果与卦辞爻辞" src="docs/screenshots/result.png" width="49%"></a>
</p>
<p align="center"><sub>起卦排盘 · 成卦结果（点击查看大图）</sub></p>

## 使用方式

1. 在输入框填写心中所问之事（可留空），点击「开始起卦」。
2. 连续抛掷六次铜钱（自初爻至上爻），每次支持以下任一方式出手：
   - 在盘面按住抓起铜钱，拖动后松手甩出；
   - 点击「抛掷铜钱」按钮（或按空格键）直接抛起；
   - 长按「抛掷铜钱」按钮蓄力，松手向前抛入盘中。
3. 铜钱按传统金钱课计爻（三背老阳 ○、二背一字少阴、二字一背少阳、三字老阴 ×）。若出现铜钱立起，按提示重抛本爻。
4. 六爻落盘后，右侧展示首抛时间（含农历与干支）、AI 解卦入口、本卦与变卦卦辞爻辞（可切换显示白话译文），底部提供「复制提示词」按钮。
5. 每次成卦及解卦结果会自动保存在当前浏览器中，点击顶栏「历史记录」可随时回看或删除。

## 部署

问爻推荐使用 Cloudflare Workers 免费套餐托管。未配置模型密钥时仍可正常起卦与复制提示词；配置后自动开启在线 AI 解卦。

### Fork 后部署

1. [Fork 本仓库](https://github.com/cr-zhichen/wenyao/fork)。
2. 在 Cloudflare 控制台打开 **Workers & Pages → Create → Import a repository**，选择你的 Fork。
3. 构建命令填写 `pnpm build`，部署命令填写 `npx wrangler deploy`，其余保持默认并部署。
4. 如需开启在线 AI 解卦，在 Worker 的 **Settings → Variables and Secrets** 中添加下方配置项。

升级时在 Fork 页面点击 **Sync fork → Update branch**，Cloudflare 会自动重新部署并保留控制台中的配置项。

### 一键部署

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/cr-zhichen/wenyao)

按页面提示连接 GitHub 即可完成部署。该方式会在你的 GitHub 账号下新建独立仓库，不会自动同步上游更新；需要持续更新时建议使用 Fork 后部署。

### 配置

在 Cloudflare Worker 的 **Variables and Secrets** 中按需设置（本地预览可写入 `.dev.vars`）：

| 变量名 | 作用 | 默认值 |
| --- | --- | --- |
| `AI_API_KEY` | OpenAI 兼容模型接口密钥（建议存为 Secret）；留空则关闭在线解卦 | 无 |
| `AI_BASE_URL` | OpenAI 兼容模型接口地址 | `https://api.deepseek.com/v1` |
| `AI_MODEL` | 解卦使用的模型名称 | `deepseek-flash` |
| `AI_REASONING_EFFORT` | 思考等级，可选 `none`、`minimal`、`low`、`medium`、`high`、`xhigh`、`max` | 不发送（跟随模型默认） |
| `AI_MAX_TOKENS` | 输出 token 上限；设为 `0` 或留空则不限制，避免思考模型截断正文 | 不限制 |
| `DAILY_LIMIT_PER_IP` | 单个网络每 24 小时免费解卦次数上限；设为 `0` 关闭 | `20` |
| `DAILY_LIMIT_GLOBAL` | 全站每 24 小时免费解卦总次数上限；设为 `0` 关闭 | `500` |
| `TURNSTILE_SITE_KEY` | Cloudflare Turnstile 站点密钥（与下方密钥同时填写时启用人机校验） | 关闭 |
| `TURNSTILE_SECRET_KEY` | Cloudflare Turnstile 服务端密钥（建议存为 Secret） | 关闭 |

> 注意：在线解卦会向你配置的模型服务发送所问内容与卦象；起卦运算与历史记录始终只保存在本地浏览器。

### 本地运行

需要 [Node.js](https://nodejs.org) 22 及以上版本与 [pnpm](https://pnpm.io)。

```bash
pnpm install
pnpm dev
```

启动后在浏览器打开 `http://localhost:3000`。如需连同 Worker 解卦接口一起本地预览，在根目录创建 `.dev.vars` 填入 `AI_API_KEY` 后运行 `pnpm build && npx wrangler dev`。

## 许可证

[MIT](LICENSE)
