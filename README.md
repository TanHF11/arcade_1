# 8-BIT 夜厅

多人联机的像素街机厅。走进霓虹大厅，和其他玩家一起在机台前投币开打。

- **大厅**：可走动的 2D 像素大厅，实时看到其他玩家、表情气泡、机台上的 LIVE 状态
- **NEON PONG**：1v1 实时对战，先得 7 分获胜
- **BYTE SNAKE**：4 人同场贪吃蛇，撞墙 / 撞蛇身出局
- **PIXEL BREAKOUT**：1v1 双半场打砖块，先清空自己半场 20 块砖获胜
- **联机**：服务端权威模拟，房间自动匹配，无人时 CPU 补位，支持围观
- **断线保护**：掉线后 30 秒保留座位（CPU 代打），重连直接回到原对局
- **状态反馈**：HUD 实时显示 PING，弱网给出提示
- **排行榜**：JSON 文件持久化（零原生依赖），结算后自动写入
- **氛围**：CRT 扫描线、霓虹灯牌、像素字体、Web Audio 合成音效

完整功能列表与验收清单见 **[FEATURES.md](./FEATURES.md)**。

## 快速开始

```bash
npm install

# 开发：服务端 3001 + 客户端 5173（Vite 代理 /ws）
npm run dev
# 打开 http://localhost:5173

# 生产：构建前端，用同一个 Node 服务托管静态文件与 WebSocket
npm run build
npm start
# 打开 http://localhost:3001
```

要求 Node >= 20。首次进入输入昵称即可，服务端会签发匿名 token 存在 localStorage。

## 局域网 / 手机访问

服务端监听所有网卡，同一 Wi-Fi 下的其他电脑或手机可以直接访问：

```bash
# 生产模式（推荐，单端口）
npm run build
npm start
# 其他设备打开 http://<本机局域网IP>:3001

# 开发模式（Vite 已开启 host）
npm run dev
# 其他设备打开 http://<本机局域网IP>:5173
```

查看本机局域网 IP：

```powershell
ipconfig
# 找无线局域网适配器 WLAN 的 IPv4 地址，例如 192.168.1.23
```

启动时服务端也会直接打印所有可用地址，例如：

```
[8-BIT 夜厅] LAN: http://192.168.1.23:3001  (WLAN)
[8-BIT 夜厅] QR:  http://localhost:3001/qr
```

### 手机扫码进入

在电脑上打开 `http://localhost:3001/qr`，或点击游戏右上角的 **QR** 按钮：

- 页面会为每块网卡生成一个二维码，标注「推荐」的通常是 WLAN
- 手机连同一个 Wi-Fi / 热点，用相机扫码即可进入大厅
- 开发模式下 `http://localhost:5173/qr` 也可用，二维码会自动指向 5173 端口

访问不了时依次检查：

1. Windows 防火墙是否允许 Node.js 入站（首次运行会弹窗，选择「允许专用/公用网络」）
2. 当前网络是否被系统识别为「公用网络」——公用网络默认拦截入站，可把 Wi-Fi 设为专用网络
3. 路由器 / 手机热点是否开启了 AP 隔离（隔离模式下设备之间不能互访）
4. 公司/酒店 Wi-Fi 常会拦截设备互访，换一个网络或用手机热点

也可以用管理员 PowerShell 直接放行端口：

```powershell
netsh advfirewall firewall add rule name="8-BIT Arcade 3001" dir=in action=allow protocol=TCP localport=3001
netsh advfirewall firewall add rule name="8-BIT Arcade 5173" dir=in action=allow protocol=TCP localport=5173
```

## 玩法

| 操作 | 说明 |
| --- | --- |
| `WASD` / 方向键 | 大厅移动 |
| `E` | 走近机台后投币进入 |
| `ESC` | 离开机台 / 关闭面板 |
| `L` | 打开最高分榜 |
| `1` ~ `5` | 发送表情 |
| `R` | 结算界面再来一局 |

- 机台最多 2 人（Pong / Breakout）或 4 人（Snake），满座后进入围观席
- 等待 3.5 秒会填充 CPU 并进入 3 秒倒计时，保证随时可以演示
- 中途离开时座位由 CPU 接管；对局结束 12 秒后自动重开
- 手机端：左下虚拟摇杆移动 / 控制球拍，右下按钮互动 / 离开

## 架构

```
arcade_1/
├─ packages/shared/          # 客户端与服务端唯一的规则来源
│  └─ src/
│     ├─ constants.ts        # 世界尺寸、机台布局、速度、座位配色
│     ├─ hall.ts             # 大厅移动与碰撞（两端复用，客户端做预测）
│     ├─ protocol.ts         # C2S / S2C 消息类型
│     └─ games/
│        ├─ pong.ts          # 球拍、反弹、计分（纯函数 stepPong）
│        ├─ snake.ts         # 转向、碰撞、食物、胜负（纯函数 stepSnake）
│        └─ breakout.ts      # 双半场砖块、球拍、失球重发（纯函数 stepBreakout）
├─ apps/server/              # Node + ws
│  └─ src/
│     ├─ server.ts           # HTTP 静态托管 + WS 接入 + 大厅广播
│     ├─ room.ts             # 房间、座位、倒计时、权威 tick、围观
│     ├─ bots.ts             # Pong / Snake 的 CPU 策略
│     ├─ leaderboard.ts      # JSON 持久化排行榜
│     └─ types.ts
├─ apps/client/              # Vite + TS + Canvas
│  └─ src/
│     ├─ main.ts             # 场景、输入、UI、主循环
│     ├─ net.ts              # WebSocket 客户端与重连
│     ├─ hall/               # 大厅渲染、快照插值
│     ├─ games/              # Pong / Snake 渲染层（不含规则）
│     ├─ audio.ts            # Web Audio 合成音效
│     └─ style.css           # 霓虹主题 + CRT 滤镜
└─ scripts/                  # 冒烟测试
```

**关键约定**：游戏规则只写在 `packages/shared` 里。服务端跑权威循环，客户端只渲染并做本地预测，保证分数可信、双方状态一致。

### 同步策略

| 场景 | 频率 | 方式 |
| --- | --- | --- |
| 大厅 | 15 Hz | 服务端广播位置，客户端本地预测 + 平滑校正，远端 120ms 插值 |
| Pong | 30 Hz | 服务端权威物理，客户端做 33ms 状态插值 |
| Snake | 10 Hz | 服务端权威网格模拟，直接渲染 |

## 测试

```bash
npm run typecheck

# 需要先启动服务端（npm start）
npm run smoke:protocol   # 双 WebSocket 客户端：登录、入座、倒计时、输入、CPU 接管、离开、PING、断线重连
npm run smoke:full       # 完整打完一局 Pong，验证结算与排行榜写入（约 45s）
npm run smoke:visual     # 无头 Chrome：大厅 -> Pong -> 排行榜 -> Snake -> Breakout，截图到 .preview/
```

`smoke:visual` 使用本机 Chrome（可用 `CHROME` 环境变量指定路径），需要先 `npm run build` 并启动服务端。

## 配置

| 环境变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3001` | 服务端端口 |
| `DATA_DIR` | `apps/server/data` | 排行榜存档目录 |
| `CLIENT_DIST` | `apps/client/dist` | 生产环境静态文件目录 |
| `SESSION_GRACE_MS` | `30000` | 断线保留座位的宽限时间（毫秒） |
| `CHROME` | Chrome 默认安装路径 | 视觉测试用的浏览器路径 |

## 部署

单进程同时托管前端与 WebSocket，只需要一个支持长连接的 Node 托管环境（Fly.io / Railway / Render / 自建 VPS）：

```bash
npm ci
npm run build
npm start
```

TLS 由平台或反向代理负责；客户端会自动使用 `wss://`。

## 已知限制 / 后续方向

- 超过 30 秒宽限期后座位释放；断线恢复不支持跨服务器实例
- 排行榜为单机 JSON 文件，多人规模可换 Redis / SQLite
- 暂无好友、私密房间、每日挑战、金币与机台皮肤
- 围观人数不做上限，后续可按机台限流
- 大厅移动为轻量同步，竞速类玩法需迁移到权威输入 + 回滚
