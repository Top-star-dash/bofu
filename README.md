# 博富·福美城 · 幸运抽奖 H5

Next.js 16 + Prisma 7 + MySQL，包含移动端抽奖 H5 与后台管理。

> **Agent / 新人入口**：[知识索引.md](./知识索引.md)（文档地图、目录入口、业务链路、易踩坑约定）。

## 本地启动

```bash
npm install
npm run db:push                # 按 schema 建表（本项目未用 migrations）
npm run db:seed                # 初始化管理员/活动/奖品
APP_ENV=TEST npm run dev       # 本地必须覆盖为 TEST，否则会强制走微信授权
```

- H5：<http://localhost:3000/>
- 后台：<http://localhost:3000/admin>（种子账号 `bofuadmin` / `bofuadminNsw1!`）

`APP_ENV=TEST` 时不校验微信身份，直接用 `dev_<时间戳>` 作为 openid，方便本地联调。

本地若出现 `pool failed to retrieve a connection` / `45028`：多半是库不存在或账号无权限。用 root 建库并授权后再 `npm run db:push && npm run db:seed`：

```sql
CREATE DATABASE IF NOT EXISTS bofu_fumei_lottery CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
GRANT ALL PRIVILEGES ON bofu_fumei_lottery.* TO 'dev'@'localhost';
FLUSH PRIVILEGES;
```

## 环境变量

可参考仓库根目录 [`.env.example`](./.env.example) 复制为 `.env` 后填写（勿提交真实密钥）。

| 变量 | 必填 | 说明 |
|---|---|---|
| `DATABASE_URL` | 是 | MySQL 连接串，`mysql://user:pass@host:3306/db`（Prisma 走 `@prisma/adapter-mariadb`，兼容 MySQL 8 / MariaDB 10.11）。`src/lib/db.ts` 会自动打开 `allowPublicKeyRetrieval`，避免本地 MySQL 8 连不上 |
| `SESSION_SECRET` | 是 | 顾客/后台 JWT 与授权 state 的签名密钥 |
| `APP_ENV` | 是 | `PRODUCTION` 时启用微信授权；其他值视为联调 |
| `WECHAT_APP_ID` / `WECHAT_APP_SECRET` | 生产必填 | 公众号 AppID / AppSecret（服务号需有网页授权权限） |
| `PUBLIC_BASE_URL` | 建议 | 如 `https://bofu.gdruixiang.com`。反代后 `request.url` 是内网地址，配了它才能生成正确的回调域名 |
| `WECHAT_OAUTH_SCOPE` | 否 | 默认 `snsapi_userinfo`（取昵称头像）；填 `snsapi_base` 则静默授权不取资料 |
| `SMS_PROVIDER` | 否 | 手机号校验：`none`（默认）/ `aliyun` / `baidu` / `miniprogram` |
| `ALIYUN_SMS_ACCESS_KEY_ID` / `ALIYUN_SMS_ACCESS_KEY_SECRET` | aliyun 时必填 | 阿里云短信 AccessKey |
| `ALIYUN_SMS_SIGN_NAME` | 否 | 签名名称，默认 `锐翔科技` |
| `ALIYUN_SMS_TEMPLATE_CODE` | 否 | 模板 CODE，默认 `SMS_317035268`（变量 `code`） |
| `BAIDU_SMS_ACCESS_KEY_ID` / `BAIDU_SMS_SECRET_ACCESS_KEY` | baidu 时必填 | 百度云 SMS AccessKey |
| `BAIDU_SMS_SIGNATURE_ID` | baidu 时必填 | 短信签名 **ID**（控制台「签名管理」复制，形如 `sms-sign-xxxx`，不是签名名称） |
| `BAIDU_SMS_TEMPLATE_ID` | 否 | 模板 ID，默认 `sms-tmpl-rrrCBf64179`（变量 `SMSvCode`） |
| `WX_APP_ID` / `WX_APP_SECRET` | miniprogram 时必填 | **小程序** AppID / Secret（与公众号 `WECHAT_*` 分开） |
| `WX_MP_USERNAME` | miniprogram 时必填 | 小程序原始 ID（`gh_xxxx`），开放标签 `username` fallback；用**小程序账号**登录公众平台查看，不是服务号 AppID |
| `WX_MP_PATH` | 否 | 开放标签跳转页路径，默认 `pages/phone/index`（勿带 query；服务端追加 `ticket` / `apiBase`） |
| `WX_MP_ENV_VERSION` | 否 | 开放标签跳转的小程序版本：`release`（默认，正式版）/ `trial` / `develop`；未发布正式版时填 `trial` |

### 手机号校验（短信 / 小程序）

- `SMS_PROVIDER=none`：留资不校验手机号来源，表单与原先一致。
- `SMS_PROVIDER=aliyun|baidu`：bootstrap `phoneVerifyMode=sms`（`smsRequired: true`）；H5 展示「验证码 + 获取验证码」；`POST /api/sms/send` 发码，留资校验通过后才写入。
  - 规则：6 位数字、有效 5 分钟、同一手机号 60 秒内不可重复发送；防重放；`SmsCode` 表存哈希。
- `SMS_PROVIDER=miniprogram`：bootstrap `phoneVerifyMode=miniprogram`；H5 用开放标签跳转「博富 · 福美城」小程序取号；`POST /api/mp/phone/ticket` → 小程序 `bind` → 关小程序回 H5 自动填入；留资须与已绑定手机号一致。
  - 前置：公众号已认证、JS 安全域名已配；小程序 request 合法域名含本站（须 https）；隐私指引声明手机号；`WX_MP_USERNAME` 填小程序 `gh_` 原始 ID；`PUBLIC_BASE_URL` 写入跳转 path 的 `apiBase` 供小程序回传。开放标签 `appid` 取 `WX_APP_ID`；默认跳正式版，联调可设 `WX_MP_ENV_VERSION=trial`。
- 示例（勿把真实密钥提交进 Git）：

```env
SMS_PROVIDER=none
# SMS_PROVIDER=aliyun
ALIYUN_SMS_ACCESS_KEY_ID=
ALIYUN_SMS_ACCESS_KEY_SECRET=
ALIYUN_SMS_SIGN_NAME=锐翔科技
ALIYUN_SMS_TEMPLATE_CODE=SMS_317035268
# SMS_PROVIDER=baidu
BAIDU_SMS_ACCESS_KEY_ID=
BAIDU_SMS_SECRET_ACCESS_KEY=
BAIDU_SMS_SIGNATURE_ID=
BAIDU_SMS_TEMPLATE_ID=sms-tmpl-rrrCBf64179
# SMS_PROVIDER=miniprogram
WX_APP_ID=
WX_APP_SECRET=
WX_MP_USERNAME=
WX_MP_PATH=pages/phone/index
WX_MP_ENV_VERSION=release
```

## 微信授权

> 授权、JS-SDK 分享、朋友圈卡片/裸链、公众号后台与排障：**见 [`微信开发.md`](./微信开发.md)**。

```
用户打开 H5
  → 服务端检测无 bofu_customer_session 且 APP_ENV=PRODUCTION 且 UA 含 MicroMessenger
  → 302 /api/auth/wechat/start?r=/
  → 302 open.weixin.qq.com/connect/oauth2/authorize
  → 微信回调 /api/auth/wechat/callback?code&state
  → code 换 openid（+ snsapi_userinfo 取昵称头像）
  → ensureCustomer → 写 cookie → 302 回首页?wx=ok
```

- `state` 使用 `SESSION_SECRET` 做 HMAC 签名，10 分钟过期，防开放重定向。
- 授权失败会带 `wx=fail&reason=...` 回到首页（Toast 提示原因），**不挡浏览**，不会循环跳转。
- 未授权仍可看活动/楼盘；点击抽奖、留资或「我的奖品」时弹出可关闭的授权引导。
- **公众号后台需配置**：网页授权域名 = 站点域名；`/api/auth/wechat/callback` 挂在同域名下，无需单独配置。
- 非微信环境（PC 浏览器）不自动跳转，可浏览；抽奖时提示用微信打开。

## 后台功能

| 页面 | 路径 | 说明 |
|---|---|---|
| 数据概览 | `/admin` | 曝光、参与、留资、抽奖、中奖统计 |
| 活动配置 | `/admin/settings` | 标题/时间/分享/地址外链/核销密码/次数规则/公告/规则文案 |
| 奖品管理 | `/admin/prizes` | 增删改、库存、概率（合计 100% 才可保存）、兜底奖 |
| 顾问管理 | `/admin/consultants` | CRUD、启停、默认顾问、二维码、Excel 批量导入 |
| 素材管理 | `/admin/assets` | Logo/KV/海报/转盘/楼盘资产上传与排序 |
| 线索管理 | `/admin/leads` | 筛选/分页/脱敏/导出 CSV；`/admin/leads/[id]` 详情含备注、分层、人工改绑、行为轨迹 |
| 核销台 | `/admin/redeem` | 核销码 + 核销密码查询，二次确认核销，记录核销人与操作日志 |
| 数据统计 | `/admin/stats` | 顾问维度漏斗与排行、库存预警、按日期筛选、xlsx 导出 |
| 用户与角色 | `/admin/users` | 账号、多角色分配、角色权限、启停、重置密码 |

核销接口：`POST /api/admin/redeem`，`action=query|confirm`，需 `redeem` 权限。
导出接口：
- `GET /api/admin/leads/export`：线索 CSV（带 BOM），需 `leads` 权限。
- `GET /api/admin/export/sales`：《销售推广有效点击与转化汇总表》xlsx，支持 `from` / `to` / `consultant`（`__unassigned__` = 未归属），需 `stats` 权限。顾问筛选只收窄明细行，总览指标卡保持全量。
- `GET /api/admin/export/prizes`：《客户中奖与现场兑奖明细表》xlsx，支持 `from` / `to` / `consultant` / `status`（`PENDING` / `REDEEMED` / `EXPIRED`），需 `stats` 权限。

`/admin/stats` 工具栏按日期、归属顾问、核销状态筛选；点「统计」应用筛选后，两个导出按钮会把当前条件透传给接口。「有效点击」即按 OpenID 去重的 customers。核销状态只影响中奖与现场兑奖明细表。


## Apache 反向代理

Next 以 `next start -p 3007` 运行在 127.0.0.1，Apache 需保留 Host 并透传协议，否则微信回调域名会算错。线上实际配置（`/etc/apache2/sites-available/bofu-le-ssl.conf`）：

```apache
DocumentRoot /mnt/data/html/bofu/public
<Directory /mnt/data/html/bofu/public>
    Options -Indexes +FollowSymLinks
    AllowOverride None
    Require all granted
</Directory>

# 微信域名校验文件由 Apache 直出，不经过 Node
Alias /MP_verify_XXXX.txt /mnt/data/html/bofu/public/MP_verify_XXXX.txt
ProxyPass /MP_verify_XXXX.txt !

ProxyPreserveHost On
ProxyRequests Off
ProxyTimeout 60
RequestHeader set X-Forwarded-Proto "https"
RequestHeader set X-Forwarded-Port "443"
ProxyPass / http://127.0.0.1:3007/ retry=0
ProxyPassReverse / http://127.0.0.1:3007/
```

- 微信校验文件也放在 `public/`，Next 自己就会在站点根路径直出；Apache 那条 `Alias` 只是兜底（Node 挂了也能通过校验）。
- 若不方便改反代头，直接设置 `PUBLIC_BASE_URL` 也可。

## 常用命令

```bash
npm run build          # prisma generate && next build
npm run lint
npm run db:seed
npx prisma migrate deploy
npm run images:webp    # 把 public 下 jpg/png 批量转同名 webp 并删除原图（--keep 可保留）
```

## 图片优化

- 后台 `/api/admin/upload` 上传的 jpg/png 统一输出 WebP（GIF 动图保留原格式），最长边 1600px、质量 80。
- 历史素材可执行 `npm run images:webp` 批量生成同名 `.webp`，转换成功后删除原图；代码会把 `/property`、`/activity`、`/uploads` 下的 jpg/png 自动指向同名 webp，数据库无需改字段。
- **`public` 下只保留 `.webp`**，不再保留 jpg/png 原图；微信分享封面同样使用 webp。

## 部署（SFTP → RX）

代码放在 RX 的 `/mnt/data/html/bofu`（系统盘 `/var/www` 已用 96%，数据盘 `/mnt/data` 还剩 36G），pm2 以 `127.0.0.1:3007` 运行，Apache 反代 `bofu.gdruixiang.com`；启动参数见 `ecosystem.config.cjs`。

```bash
bash scripts/deploy-sftp.sh            # 上传 + npm ci + prisma generate + 迁移/db push + build + pm2 重启
bash scripts/deploy-sftp.sh --install  # 只到 npm ci，不构建不重启
bash scripts/deploy-sftp.sh --upload   # 只上传代码
bash scripts/deploy-sftp.sh --env      # 强制用本地 .env 覆盖服务器上的
```

脚本把源码打成约 5MB 的包（排除 `node_modules`、`.next`、`.git`、`.env`），用 SFTP 传到 `/mnt/data/html/bofu/.incoming/src.tar.gz`，再 ssh 上去解包、装依赖、`prisma generate`、**同步表结构**、构建、重启 pm2。
服务器上首次没有 `.env` 时会自动补一份，之后不再覆盖，避免把线上配置冲掉。

> 表结构同步：仓库里有 `prisma/migrations/*/migration.sql` 时执行 **`prisma migrate deploy`**（只应用库里尚未记录的迁移）；没有迁移文件时回退 **`prisma db push`**。`prisma generate` 只生成客户端、不动表结构——少了同步这一步，新代码查新增字段会直接 `P2022 ColumnNotFound`（2026-11-25 线上全站 500 就是这个原因）。`db push` 不传 `--accept-data-loss`，需删列/收窄类型会失败并中止部署。

> Windows 版 sftp 不支持 `mkdir -p`，也不认 MSYS 路径，所以脚本里目录用 ssh 建、文件用 `lcd` + 相对路径传。

### 服务器数据库

RX 上跑的是 MariaDB 10.11（`127.0.0.1:3306`，只监听本机），库 `bofu_fumei_lottery`，账号用服务器既有的 `dev`：

```bash
# 建库（首次）
sudo mysql -e "CREATE DATABASE IF NOT EXISTS bofu_fumei_lottery CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"

# 建表 + 种子（无迁移文件时用 db push；有 migrations 则用 migrate deploy）
ssh RX "cd /mnt/data/html/bofu && npx prisma db push && npm run db:seed"
# 或：ssh RX "cd /mnt/data/html/bofu && npx prisma migrate deploy && npm run db:seed"
```

`.env` 里对应 `DATABASE_URL="mysql://dev:<密码>@127.0.0.1:3306/bofu_fumei_lottery"`。
改过 schema 后，本地用 `npm run db:migrate` 生成迁移文件并提交；`bash scripts/deploy-sftp.sh` 会自动 `migrate deploy`（无迁移则 `db push`）。手工部署时仍需自己跑同步，`npm run build` 里的 `prisma generate` 只重生成客户端、不动表结构。
