# Razzia for Dopame OS

A quiz-party game (host screen + players on their own windows, answers and scores
live over Socket.IO), packaged as one Dopame OS app: one backend, one port, no
external services.

![The end of a game](docs/podium.png)

## 原项目

- 上游：<https://github.com/Ralex91/Razzia>
- 版本：v4.1.1，迁移基准 commit `ea50805d9bb1c016c861e0a93f95e99e22267186`
- 许可证：MIT（见 `vendor/razzia/LICENSE`，上游署名保留在页面底部与 `vendor/razzia/README.md`）
- 上游形态：pnpm monorepo，`packages/web`（React + Vite，3000 端口）与
  `packages/socket`（Hono + Socket.IO，3001 端口），生产环境用 nginx 把 `/ws`、`/api`
  反代到 3001。

## 改了什么、为什么

1. **两个端口合并成一个 `server.ts`。** Dopame 的应用后端只能有一个 `listen()`，而且
   不对外开 TCP 端口。现在 `server.ts` 建唯一的 `node:http` server：
   `/api/*` 交给上游 Hono app，`/ws` 交给 Socket.IO（升级与 polling 都在同一个 server 上），
   其余路径返回 `public/` 里的前端，找不到文件时回退 `index.html` 给前端路由。
   上游 `packages/socket` 原封不动地打成一个 ES 模块 `vendor/razzia/server.mjs`，
   只是去掉了它自己的 `listen(3001)`。
2. **前端不需要改连接地址。** 上游客户端本来就是 `io("/", { path: "/ws" })`、
   `/api/...` 相对路径，靠 nginx 转发到 3001。现在同源同端口，`/ws` 和 `/api`
   直接落在同一个后端上，`public/` 里的构建产物与上游一致。
3. **`JWT_SECRET` 持久化、`MANAGER_PASSWORD` 有默认值。** 首次启动生成 32 字节随机串存到
   `ACDE_APP_DATA/jwt.secret`（重启后会话仍有效）；管理密码默认 `dopame`，README 写明
   （平台没有地方让用户填环境变量，没有默认值管理端就永远进不去）。
4. **数据写应用数据目录。** 上游按 `process.cwd()/../../config` 找 `config/`，这里把
   `CONFIG_PATH` 指向 `ACDE_APP_DATA/config`：题库、成绩、上传的题目配图/音视频都在那里，
   不写安装目录。
5. **玩家身份改成每个窗口一份。** 平台里同一应用的多个窗口共享 `localStorage`，而上游把
   会话 token 存在 `localStorage`——两个窗口会是同一个 `clientId`，第二次加入会被
   “playerAlreadyConnected” 拒绝。token 与 `game_id`/`game_pin` 改存 `sessionStorage`
   （平台语义：每窗口独立、仅内存），两个窗口就是两个玩家。
6. **允许一个应用开多个窗口**（`"multiple": true`）：一台机器上同时开主持窗口和玩家窗口
   才是完整的验收场景。窗口没有地址栏，所以首页右上角加了一个 “Host a game”（齿轮）
   入口进入 `/manager`，管理端密码解锁后建题、开局。
7. **`/media/*` 与 `/branding/*` 由后端提供。** 上游靠 nginx 静态目录，这里由 `server.ts`
   从 `ACDE_APP_DATA/config/media`、`.../branding` 读（`/branding/theme.json` 默认不存在，
   前端会安静地忽略）。

改动清单（文件级）见 `vendor/razzia/README.md`，前端只有 6 处小改，后端逻辑零改动。

## 随包带的 / 现场安装的服务

- 无外部服务、无数据库、无 Redis、无 nginx、无原生模块。
- 前端（React 产物、字体 Rubik、音效 mp3）都在包内，无外网 CDN 依赖。
- 后端依赖（hono、socket.io、zod、file-type、nanoid、uuid、dayjs、http-status-codes）
  已打进 `backend/server.js`，安装后不需要 `npm install`。
- 运行时写入：`ACDE_APP_DATA/jwt.secret`、`ACDE_APP_DATA/config/{quizz,results,media}/`。

## 核心功能验证步骤

1. 打开应用 → 右上角齿轮 **Host a game** → 输入密码 `dopame` → 进入 Configurations。
2. **Quizz** 标签 → **Create Quizz** → 填标题、题目、答案（默认 A 为正确）→
   **Add question** 再加一题 → **Save**（提示 “Quizz saved successfully”）。
3. **Play** 标签 → 选中刚建的题 → **Start game** → 页面显示 6 位 **Game PIN**。
4. 再打开一个窗口（应用的第二个窗口），首页输入该 PIN → 填昵称 → 加入；
   第三个窗口重复一次 → 主持窗口的 “Waiting for players” 下实时出现两名玩家。
5. 主持窗口点 **Start** → 逐题 **Next** → 每题结束后 **Leaderboard** 实时更新
   （答对得分、按分排序）→ 最后一题后是领奖台与总结。

在 `acdev` 里的实测（本轮，Windows / Bun 1.4.5 / acdev 1.2.3）：

| 项 | 结果 |
| --- | --- |
| 管理端密码解锁 | `dopame` 进入 Configurations |
| 新建题库 | 2 道单选题，“首都小测”，保存成功，出现在 Play 列表 |
| 开局 | PIN `161102`，主持端 “Waiting for players” |
| 两个玩家加入 | `Alice`、`Bob`，两个不同的 `clientId`，同时出现在主持端（人数 2） |
| 答题与排行榜 | 两人各答 2 题，逐题 `SELECT_ANSWER → SHOW_RESULT`，每题后 Leaderboard `Alice 984 / Bob 984`，最终领奖台 `Alice 1974 / Bob 1974` |

`acdev console --level errors` 无错误；`acdev network --failed` 只有 `/branding/theme.json`
的 404（默认无主题文件，前端静默忽略）。

## 已知限制（平台决定的，不是 bug）

- **刷新窗口会变成新玩家。** `sessionStorage` 在 Dopame 里仅内存、按窗口，刷新即清空；
  重连靠的是同一个 token。单窗口场景下这是平台语义的取舍——换来的是两个窗口能当两个玩家。
- **主持端显示的加入地址是 `http://acde.local`，二维码对手机无意义。** 平台的后端不开
  TCP 端口，局域网里的手机连不进来；同机多窗口是可以的（`multiple: true`）。上游这块是
  给公网部署设计的，这里原样保留。
- 示例题库（首次启动自动生成）里有 `placehold.co` 的示例图片，断网时该图裂开；自己建的题
  上传的图片存在本地 `config/media`。
- 一局游戏的状态只存在内存里：后端重启，进行中的对局丢失（上游行为）。

## 构建与自检

```powershell
acdev check     # ok: razzia, app / ok: windows
acdev build     # .acde/ 里是完整包：backend/server.js + web/ + package.json
acdev dev       # 本地跑起来
```

重建 `public/` 与 `vendor/razzia/server.mjs`（需要 Node 22+、Bun、pnpm）：

```powershell
git clone --depth 1 https://github.com/Ralex91/Razzia.git vendor/razzia-src
cd vendor/razzia-src; corepack pnpm install
# 前端 6 处改动见 vendor/razzia/README.md，然后：
corepack pnpm --filter @razzia/web build
cd ../..; Copy-Item -Recurse -Force vendor\razzia-src\packages\web\dist\* public\
# 后端：
cd vendor\razzia-src; Copy-Item ..\..\tools\dopame-entry.ts packages\socket\src\dopame.ts
bun build packages\socket\src\dopame.ts --target node --format esm --outfile ..\razzia\server.mjs
```

## 用了哪些 AI 工具

- 豆包（Doubao）Agent，按 `MIGRATION-BRIEF.md` 执行；全程用 `acdev` 1.2.3 构建、运行、
  截图与驱动界面（`acdev inspect/act/eval/shot/console/network`）。
- 构建工具：Bun 1.4.5、pnpm 11.28.7（corepack）、Vite 8（上游自带）。
