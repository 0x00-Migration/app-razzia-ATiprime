# Razzia → Dopame OS 迁移说明（交给执行 AI 的工作说明）

> 你是执行这次迁移的 AI。读完直接动手，不要回头问背景。
> 目标：把 Razzia 迁移成 Dopame OS 应用，通过 Star Hunter 验收。

---

## 0. 一句话任务

把开源项目 **Razzia v4.1.1**（MIT，GitHub `Ralex91/Razzia`，React + Hono + Socket.IO）
打包进 `acdev` 工程，做成在干净 Dopame OS 上装上就能用、4 条核心功能全部可用的应用。

同目录下 `app-linuxdash-ATiprime/` 是**已经通过自测的参考实现**（同赛事另一个迁移），
`server.ts` 的写法、`entry: "/"`、静态资源布局、README 结构、CI 可直接参考。

---

## 1. 现场信息

| 项 | 值 |
|---|---|
| 工程目录 | `D:\ITEMs\AI作品\李大海C-Linux\app-razzia-ATiprime` |
| Git 远端 | `https://github.com/0x00-Migration/app-razzia-ATiprime.git`（只能推这个仓库） |
| 系统 | Windows，Node v24.19.0，Bun 1.4.5，acdev 1.2.3（`acdev doctor` 应全绿） |
| 截止 | **2026-12-10 23:59:59（北京时间）**；只认截止时 `main` 那一版 |
| 领取保护 | **2026-12-07 14:37 前必须至少 push 一次**，否则项目被收回 |
| 提交方式 | 推到远端 main 即提交 |

工程现在是 `acdev new` 空模板，全部要改。

---

## 2. 验收标准

### 2.1 三条硬指标

1. **完整打包**：前端、后端、依赖都在包里，不套远程网页壳。
2. **独立运行**：干净 Dopame OS 上只装这一个应用就能跑。
3. **功能完整**：下面 4 条**逐条**可用，只做到一部分算不通过。

### 2.2 Razzia 的 4 条核心功能

- [ ] 管理端新建一套题
- [ ] 开一局，得到房间码
- [ ] 另外两个窗口用房间码加入
- [ ] 答题后排行榜实时更新

### 2.3 难度与分数

C 档 10 分，原始分 1：`后端形态 0 / 数据层 0 / 外部程序 0 / 进程 1 / 页面 0 / 界面 0 / 功能改造 0 / 规模 0`。
那 1 分在「进程」——因为它是**多进程 + Socket.IO 实时同步**，这也是本次迁移唯一的技术难点。

---

## 3. 上游分析（已核实）

```
Ralex91/Razzia  v4.1.1  MIT
├── package.json             pnpm 工作区，engines: node ^26，packageManager: pnpm@11.28.7
├── packages/common/         共享类型与 zod 校验
├── packages/web/            React + Vite 前端（socket.io-client）
├── packages/socket/         Hono + Socket.IO 后端（rolldown 打包成 dist/index.cjs）
├── packages/e2e/            Playwright 测试（不用管）
└── docker/nginx.conf        官方用 nginx 反代，把 /socket.io 转到 3001
```

`packages/socket/src/index.ts` 的关键逻辑：

```ts
const WS_PORT = Number(process.env.SOCKET_PORT) || 3001
const server = createAdaptorServer({ fetch: app.fetch })
createSocketServer(server)          // socket.io 挂在同一个 http server 上
server.listen(WS_PORT, ...)
```

环境变量（`.env.example`）：

| 变量 | 作用 | 迁移后怎么办 |
|---|---|---|
| `MANAGER_PASSWORD` | 管理端解锁密码，**必填** | 给一个默认值（如 `dopame`），README 写明 |
| `JWT_SECRET` | 会话签名，≥32 字符 | 首次启动生成一次，存应用数据目录 |
| `WEB_PORT` / `SOCKET_PORT` | 两个端口 | 合并到一个后端，见 4.2 |

### 3.1 与浏览器不同的平台限制

- 后端**不对外开 TCP 端口**：`listen(3000)` 会被运行时改写成应用私有 unix socket
- 页面来源固定 `http://acde.local`，没有地址栏
- 没有 Service Worker / WebRTC / MediaSource；`crypto.subtle` 只有 `digest`
- `confirm()` 恒 `false`、`prompt()` 恒 `null`
- 多个窗口是**同一个用户**（共享 cookie/localStorage）

---

## 4. 目标架构

### 4.1 目录

```
app-razzia-ATiprime/
├── acde.config.jsonc          # id razzia、entry "/"、backend.port 3000
├── package.json               # name razzia
├── server.ts                  # 合并后的唯一后端：静态资源 + Hono 路由 + Socket.IO
├── public/                    # packages/web 的 dist 产物
├── vendor/razzia/             # LICENSE、websocket-protocol.md 等
└── README.md
```

### 4.2 合并两个端口（核心工作）

原来 **web 3000 + socket 3001**，Dopame 上只能有一个 `listen`。做法：

1. 用 `packages/socket` 的 `app` 与 `createSocketServer`，在 `server.ts` 里建**一个** http server
2. 同一个 server 上：
   - `/socket.io/*` → Socket.IO 处理
   - 其它路径 → 先查 `public/` 静态文件，找不到回退 `index.html`
3. 前端 `socket.io-client` 改成**同源连接**（`io()`，不写 host/port），路径默认 `/socket.io`
   —— 构建前改 `packages/web` 里的连接地址，或通过 `VITE_*` 环境变量注入
4. `acde.config.jsonc` 写 `"backend": { "entry": "server.ts", "port": 3000 }`

### 4.3 ⚠️ 两个必须第一天验证的风险

#### 风险 A：Socket.IO 在 Bun 上能不能跑

Dopame OS 用 Bun 跑后端。已知 Bun 对 `node:http` 的 **upgrade** 支持不完整
（参考项目里 linux-dash 就是因为这个改用 `Bun.serve` 才让 WebSocket 通）。

先做最小验证：

```ts
// 最小实验：Bun.serve + socket.io
```

- 若握手失败（客户端一直 polling、101 不返回），改用官方 **`@socket.io/bun-engine`**（Bun 专用引擎适配器）
- 仍不行的话，最后手段是把 Socket.IO 换成 Bun 原生 WebSocket + 自己实现事件协议
  （前端也要改，工作量大，尽量别走到这一步）

**在第一小时就验证，不要等 UI 做完才发现。**

#### 风险 B：两个窗口算不算两个玩家

平台明确说"多个窗口是同一个用户"，而验收要求"另外两个窗口用房间码加入"。

先做实验：
1. `acdev dev` 打开窗口，管理端建题、开局拿房间码
2. 再开一个窗口（或同一窗口开两个标签）用房间码加入
3. 看两个窗口是不是被当成**同一个玩家**

- 如果玩家身份存在 `sessionStorage` 或每次加入都填昵称 → 天然没问题
- 如果存在 `localStorage`/cookie → 两个窗口会共用身份。处理方式：
  - 前端改成用 `sessionStorage` 存玩家 id（每个窗口独立），或
  - 允许未登录玩家用昵称加入（一般 quiz 平台都支持）
  - 实在不行，在 README 里写清"用两个不同昵称加入"，并确保 UI 支持

---

## 5. 执行步骤

### 第 0 步：环境

```powershell
acdev doctor
node --version        # 24.19（engines 写 ^26，构建基本不受影响，遇到再说）
bun --version         # 1.4.5
npm i -g pnpm@11      # 或 corepack enable
```

### 第 1 步：拉上游、构建、先跑通原版

```powershell
cd "D:\ITEMs\AI作品\李大海C-Linux\app-razzia-ATiprime"
git clone --depth 1 https://github.com/Ralex91/Razzia.git vendor/razzia-src
cd vendor/razzia-src
pnpm install
pnpm build            # packages/web/dist + packages/socket/dist
```

按 README 在本地起原版（`MANAGER_PASSWORD=xxx pnpm start`），**先确认原版四个功能在浏览器里是通的**，
这样后面出问题能分清是"迁移引入的"还是"原本就不行"。

### 第 2 步：Socket.IO + Bun 最小验证（最关键）

在工程里写一个最小 `server.ts`：`Bun.serve` 起 3000，挂上 socket.io，页面 `io()` 连接并收到一条消息。
`acdev dev --headless`，用 `acdev console --level errors` 和 `acdev network --failed` 看握手。
通过再往下；不通过按 4.3 风险 A 处理。

### 第 3 步：合并服务 + 静态资源

- `packages/web/dist/*` → 工程 `public/`
- `server.ts` 里挂 Hono `app.fetch` 和 socket server
- `JWT_SECRET`：首次启动生成 32 字节 hex，写 `ACDE_APP_DATA/jwt.secret`
- 数据/上传文件写 `ACDE_APP_DATA`

### 第 4 步：改前端 socket 地址

前端原来指向 `:3001`。改成同源后重新 `pnpm --filter web build`，覆盖 `public/`。

### 第 5 步：两窗口实验（风险 B）

`acdev dev` 开两个窗口，按 4.3 验证"两个玩家 + 排行榜实时更新"。
**这一步决定你能不能通过验收，优先级高于任何美化。**

### 第 6 步：自测

```powershell
acdev dev --headless
acdev inspect
acdev shot razzia -o shot.png
acdev console --level errors
acdev network --failed
acdev stop
```

- 管理端：密码解锁 → 新建一套题（至少 2 题）
- 开局 → 拿到房间码
- 两个窗口加入 → 答题 → 排行榜变化
- 断网/刷新不白屏

### 第 7 步：README

```markdown
# Razzia for Dopame OS

## 原项目
- 上游：https://github.com/Ralex91/Razzia
- 版本：v4.1.1（迁移基准 commit: <sha>）
- 许可证：MIT（见 vendor/razzia/LICENSE）

## 改了什么、为什么
1. 原来的 web(3000) + socket(3001) 两个端口合并成一个 server.ts（平台只允许一个后端、不开 TCP 端口）
2. 前端 socket.io 改为同源连接
3. JWT_SECRET 首次启动生成并存到应用数据目录；MANAGER_PASSWORD 默认 dopame
4. （如改动）玩家身份改用 sessionStorage，让两个窗口能作为两个玩家加入

## 随包带的 / 现场安装的服务
- 无外部服务、无数据库；会话与上传写应用数据目录
- 无原生模块

## 核心功能验证步骤
1. 管理端用 MANAGER_PASSWORD 解锁，新建一套题
2. 开一局，页面显示房间码
3. 另外两个窗口输入房间码加入
4. 答题后排行榜实时更新

## 用了哪些 AI 工具
- <如实写>
```

### 第 8 步：提交

```powershell
git add -A
git commit -m "feat: migrate Razzia to Dopame OS"
git push origin main
```

---

## 6. 禁止 / 易错

- ❌ 起两个端口（web 3000 + socket 3001）——平台只认一个
- ❌ 用 nginx/反代（官方 Docker 方案在这里不适用）
- ❌ iframe 套远程地址
- ❌ 依赖外网 CDN（字体、图标要本地化）
- ❌ 把数据写安装目录
- ❌ 引入数据库/Docker/Redis
- ⚠️ Socket.IO 必须走同源 `/socket.io`
- ⚠️ 两个窗口的身份问题必须先验证
- ⚠️ `MANAGER_PASSWORD` 必须有默认值，否则管理端永远进不去
- ⚠️ 保留 MIT 许可证与上游署名

---

## 7. 完成定义

1. `acdev check` 无 error、`acdev build` 成功
2. 单进程单端口跑起来，Socket.IO 握手正常
3. 4 条核心功能全部可用，两个窗口能作为两个玩家加入
4. `public/` 无外网资源
5. README 按模板写全
6. 已推到 main
