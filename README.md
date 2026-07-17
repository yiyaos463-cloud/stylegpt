# StyleGPT

StyleGPT 是一个 AI 驱动的学术 Word 文档排版系统。用户上传待排版的 `.docx` 论文后，可以选择系统内置会议模板、上传自己的格式模板，或直接输入自然语言格式要求。系统会识别文档结构、套用目标格式、验证最终 DOCX，并提供与下载文件一致的最终预览。

## 主要功能

- AI 识别标题、作者、单位、摘要、关键词、章节、图表和参考文献。
- 将自然语言格式要求转换为 Word 页面、字体、段落和标题规则。
- 支持上传 `.docx`、LaTeX `.zip/.tex/.tes/.cls`、`.pdf` 模板和 `.txt` 格式说明。
- 用户上传的模板会自动识别并保存，可重命名、预览和删除。
- 保留用户文档中的图片、表格、公式及其他 OOXML 对象。
- 通过“生成 → 检查 → 修正 → 再检查”的 Loop Engineering 流程验证页面尺寸、边距、分栏等关键属性。
- 提供由最终 DOCX 直接渲染的 PDF 预览，以及可删改文字内容的在线编辑模式。
- 支持中文和英文全站界面。
- 支持邮箱密码、Google 和 GitHub 登录。
- 历史记录按时间倒序展示，每页 10 条，可预览、下载和删除。

## 系统内置模板

| 模板 | 关键特性 |
| --- | --- |
| IEEE Conference 2024 | IEEE A4 双栏会议格式 |
| ICEE / ICCE 2026 | A4 单栏、作者单位脚注、Harvard 参考文献 |
| ICEEL | ACM Word 样式体系、`[n]` 参考文献 |
| GCCCE 2026 English | A4、GCCCE2026 页眉、APA/作者年份参考文献 |

内置模板使用确定性 OOXML 规则，不依赖 AI 猜测最终页面参数。用户自定义模板则结合文件结构测量和 Qwen 分析。

## 技术栈

- Next.js 16、React 19、TypeScript
- Tailwind CSS、Radix UI、Lucide React
- Qwen Plus（OpenAI 兼容接口）
- Mammoth、JSZip、docx、pdf-parse
- LibreOffice headless（本地高保真 DOCX → PDF 预览）
- docx-preview（Vercel 等无 LibreOffice 环境中的浏览器 DOCX 预览）

## 本地运行

### 1. 环境要求

- Node.js 20 或更高版本
- npm
- LibreOffice（需要最终文件预览时安装）

### 2. 安装依赖

```bash
npm install
```

### 3. 配置环境变量

在项目根目录创建 `.env.local`：

```dotenv
# Qwen 文档结构与模板分析
QWEN_API_KEY=your_qwen_api_key
QWEN_API_BASE=https://dashscope.aliyuncs.com/compatible-mode/v1

# 应用地址
APP_BASE_URL=http://localhost:3000
NEXTAUTH_URL=http://localhost:3000

# Google OAuth
GOOGLE_CLIENT_ID=your_google_client_id
GOOGLE_CLIENT_SECRET=your_google_client_secret
GOOGLE_REDIRECT_URI=http://localhost:3000/api/auth/callback/google

# GitHub OAuth
GITHUB_CLIENT_ID=your_github_client_id
GITHUB_CLIENT_SECRET=your_github_client_secret
GITHUB_REDIRECT_URI=http://localhost:3000/api/auth/callback/github

# 邮件验证码：可选择 Resend 或 SMTP
EMAIL_VERIFICATION_SECRET=replace_with_a_long_random_secret
RESEND_API_KEY=your_resend_api_key
RESEND_FROM=StyleGPT <no-reply@your-verified-domain.com>
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your_account
SMTP_PASSWORD=your_password
EMAIL_FROM=no-reply@example.com
EMAIL_FROM_NAME=StyleGPT

# LibreOffice；命令已在 PATH 中时可不设置
SOFFICE_PATH=soffice
```

不要提交 `.env.local`。项目的 `.gitignore` 已排除所有环境变量文件。

### 4. 启动开发服务器

```bash
npm run dev
```

访问 [http://localhost:3000](http://localhost:3000)。如果 3000 端口被其他进程占用，先停止该进程再重新运行命令。

## 构建与运行生产版本

```bash
npm run typecheck
npm run build
npm run start
```

本地生产服务器默认监听 `http://localhost:3000`；部署后的公开地址应通过部署平台环境变量配置。

也可以在部署前一次性执行完整检查：

```bash
npm run check
```

## 主要目录

```text
app/
  api/                 文档分析、排版、预览和认证接口
  upload/              文档与模板上传
  processing/          排版处理状态
  preview/             最终预览和内容编辑
  history/             历史记录
  login/               邮箱及 OAuth 登录
components/            导航、账号菜单和基础 UI
lib/
  builtin-templates/   内置会议模板与预览资源
  *-word.ts            各会议确定性 Word 排版规则
  docx-format-loop.ts  DOCX 检查与修正闭环
  template-*.ts        模板识别与保留式套用
public/templates/      可公开下载的模板文件
  .data/                 本地用户与验证码数据（已被 Git 忽略）
```

## 数据存储

- 邮箱账户和验证码在本地开发环境写入 `.data/`，该目录不会提交到 Git。
- OAuth 登录状态、用户模板、历史记录和生成文档保存在当前浏览器的本地存储或 IndexedDB。
- 正式多用户部署应把账户、验证码、模板和历史文档迁移到持久化数据库及对象存储；当前本地方案适合开发、演示和单机部署。

## 部署检查清单

部署前至少确认：

1. `npm run build` 成功。
2. `QWEN_API_KEY` 已在部署平台配置。
3. Google 和 GitHub 控制台中的回调地址与生产域名完全一致。
4. 邮件服务已配置并能发送验证码。
5. 部署环境安装 LibreOffice 或设置 `SOFFICE_PATH` 时使用高保真 PDF 预览；Vercel 等无 LibreOffice 环境会自动切换为浏览器 DOCX 预览，下载功能不受影响。
6. 当前邮箱账户数据保存在 `.data/`，历史文档二进制和记录主要保存在浏览器本地存储。部署到无持久磁盘的 Serverless 平台前，应将服务端账户和验证码存储迁移到正式数据库；普通持久化 Node 服务器可以直接使用当前实现。
7. 不要将 `.env.local`、API Key、OAuth Secret 或 SMTP 密码提交到仓库。
8. 在 Vercel 的 Project Settings → Functions 中启用 Fluid Compute，使 `/api/process` 可以使用代码声明的 300 秒执行时限。最终 DOCX 使用流式响应，避免 Base64 膨胀触发响应大小限制；但上传到 Vercel Function 的文档与自定义模板合计仍应低于 4.5 MB。

### Vercel OAuth 配置

在 Vercel 项目的 Environment Variables 中使用生产域名，不能复制本地的 `localhost` 地址：

```dotenv
APP_BASE_URL=https://stylegpt-ten.vercel.app
NEXTAUTH_URL=https://stylegpt-ten.vercel.app
GOOGLE_REDIRECT_URI=https://stylegpt-ten.vercel.app/api/auth/callback/google
GITHUB_REDIRECT_URI=https://stylegpt-ten.vercel.app/api/auth/callback/github
EMAIL_VERIFICATION_SECRET=replace_with_a_long_random_secret
```

若使用 Resend 向任意用户邮箱发送验证码，`RESEND_FROM` 必须属于已在 Resend 验证的自有域名；默认的 `onboarding@resend.dev` 只能向 Resend 账号本人的邮箱发送测试邮件。`EMAIL_FROM` 则是 SMTP 发件地址，两者可以同时配置。QQ SMTP 生产环境示例：

```dotenv
SMTP_HOST=smtp.qq.com
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=your_sender@qq.com
SMTP_PASSWORD=QQ邮箱生成的SMTP授权码
EMAIL_FROM=your_sender@qq.com
EMAIL_FROM_NAME=StyleGPT
```

`SMTP_PASSWORD` 必须填写 QQ 邮箱开启 SMTP 服务后生成的授权码，不是 QQ 登录密码。

Google Cloud Console 的 Authorized redirect URI 必须加入：

```text
https://stylegpt-ten.vercel.app/api/auth/callback/google
```

GitHub OAuth App 的 Authorization callback URL 必须设置为：

```text
https://stylegpt-ten.vercel.app/api/auth/callback/github
```

修改 Vercel 环境变量后必须重新部署，旧 Deployment 不会自动读取新值。生产代码也会拒绝把线上用户回调到 `localhost`，并自动使用当前部署域名作为保护性回退。

若处理页长时间显示 92%，先在 Vercel 的 Logs 中查看 `/api/process`：`FUNCTION_INVOCATION_TIMEOUT` 表示未在执行时限内完成，`FUNCTION_PAYLOAD_TOO_LARGE` 表示上传文件超过平台限制。处理页会在 413、504 或客户端等待超过 4 分 45 秒时显示明确错误，不再无限等待。

## 排版流程

```text
上传论文
  → 选择内置模板 / 用户模板 / 输入格式要求
  → Qwen 识别论文语义结构
  → OOXML 模板映射或规则生成
  → 页面几何与格式验证
  → 必要时自动修正并再次验证
  → 最终 DOCX 预览、内容删改与下载
```

## 说明

- 在线编辑仅用于修改或删除文字内容，不提供二次格式工具栏，以避免破坏会议模板的精确样式。
- 旧历史记录中的 DOCX 不会因代码更新自动重新排版；模板规则更新后需要重新处理原始论文。
- `.doc` 旧格式不作为待排版论文输入，建议先转换为 `.docx`。
