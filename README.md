# 问爻

问爻是一个在浏览器中运行的六爻起卦网页工具，通过三维物理模拟抛掷三枚铜钱，连续摇卦六次后自动排出本卦与变卦，展示完整《周易》卦辞、爻辞以及首抛时间。成卦后支持一键复制结构化的 AI 解卦提示词，直接粘贴到常用 AI 对话工具中继续解读。全部运算均在本地浏览器完成，不依赖后端服务，也不会上传所问内容。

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
4. 六爻落盘后，右侧展示首抛时间（含农历与干支）、本卦与变卦卦辞爻辞，底部提供「复制提示词」按钮。

## 部署

问爻为纯静态站点，推荐使用 Cloudflare Workers 免费套餐托管。

### Fork 后部署

1. [Fork 本仓库](https://github.com/cr-zhichen/wenyao/fork)。
2. 在 Cloudflare 控制台打开 **Workers & Pages → Create → Import a repository**，选择你的 Fork。
3. 构建命令填写 `pnpm build`，部署命令填写 `npx wrangler deploy`，其余保持默认并部署。

升级时在 Fork 页面点击 **Sync fork → Update branch**，Cloudflare 会自动重新部署。

### 一键部署

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/cr-zhichen/wenyao)

按页面提示连接 GitHub 即可完成部署。该方式会在你的 GitHub 账号下新建独立仓库，不会自动同步上游更新；需要持续更新时建议使用 Fork 后部署。

### 本地运行

需要 [Node.js](https://nodejs.org) 22 及以上版本与 [pnpm](https://pnpm.io)。

```bash
pnpm install
pnpm dev
```

启动后在浏览器打开 `http://localhost:3000`。

## 许可证

[MIT](LICENSE)
