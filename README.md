# 新大洲本田 Home Assistant 集成 (`ha-honda-sundiro`)

[![HACS Custom](https://img.shields.io/badge/HACS-Custom-orange.svg)](https://github.com/hacs/integration)
[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](LICENSE)
![Home Assistant](https://img.shields.io/badge/Home%20Assistant-2024.11%2B-41BDF5)

非官方的 **新大洲本田（Sundiro Honda）** 车联网 Home Assistant 自定义集成（适用于支持 4G T-BOX 的车型，如 **NS125LA** 等）。支持图形化 **短信验证码登录**、自动发现名下/共享车辆，并以**纯只读**方式展示油量、电瓶电压、胎压、骑行统计与定位。

---

## 功能特性

- **图形化短信登录**：在 Home Assistant UI 中输入手机号、接收短信验证码即可完成登录，无需手动抓包提取 Token。
- **纯只读设计**：仅调用只读查询接口，不提供、不触发任何远程控车或锁车指令。
- **内置自适应主题卡片（v0.2.0 / v0.3.0+）**：集成加载后自动注册 `custom:honda-sundiro-card`、`custom:honda-sundiro-trips-card` 与 `custom:honda-sundiro-stats-card`，无需手动添加 Lovelace 资源；跟随 Home Assistant 原生浅色/深色主题自动切换，提供车身外观、油量、电瓶电压、胎压、高德 GCJ-02 实时小地图（`320px`）、独立行程轨迹回放卡片及分组数据卡片。
- **自动重新认证**：新大洲本田采用单端登录策略；当 Token 失效或被其他设备踢下线时，自动触发 Home Assistant 原生「重新认证」短信弹窗。
- **零外部依赖**：仅使用 Home Assistant 内置 `aiohttp`，无需安装额外 Python 依赖包。

### 暴露实体（每辆车）

| 实体类型 | 指标名称 | 单位 / 说明 |
|---|---|---|
| `image` | 车辆外观图 | 官方透明底车辆图片（通用适配所有车型） |
| `sensor` | 电瓶电压 | `V`（精确至小数点后 1 位） |
| `sensor` | 剩余油量 | `%`（根据 `fuelCap / fuelTotalCap` 计算） |
| `sensor` | 油量格数 | `格` |
| `sensor` | 前轮胎压 / 后轮胎压 | `bar`（自动由 kPa 换算，精确至 2 位小数） |
| `sensor` | 4G 信号 | `格` |
| `sensor` | 总里程 | `km`（车辆累计总里程） |
| `sensor` | 近 30 天里程 | `km`（最近 30 天累计骑行里程） |
| `sensor` | 近 30 天骑行时长 | `h`（最近 30 天累计骑行时长） |
| `sensor` | 近 90 天骑行次数 | `次`（最近 90 天总行程段数） |
| `sensor` | GPS 卫星数 | `颗`（当前搜星数量） |
| `sensor` | 最后定位时间 | `YYYY-MM-DD HH:MM:SS`（T-BOX 最近有效 GPS 定位时间） |
| `sensor` | 最近骑行里程 | `km` |
| `sensor` | 最近骑行均速 / 极速 | `km/h` |
| `sensor` | 最近骑行时长 | `min` |
| `sensor` | 停放位置 | 详细地址文本 |
| `sensor` | 最后骑行时间 | 字符串时间戳 |
| `binary_sensor` | ACC 通电状态 / 启动状态 | 开启 / 关闭 |
| `device_tracker` | 车辆位置 | GPS 坐标（HA 原生地图自动纠偏 WGS-84，同时在属性中保留 GCJ-02 供高德小地图使用） |

---

## 内置 Lovelace 卡片 (`custom:honda-sundiro-card`)

安装并配置集成、重启 Home Assistant 并强制刷新浏览器缓存后，即可直接在仪表盘中添加主卡片与独立行程轨迹卡片，**无需手动配置前端 JS 资源**：

```yaml
type: custom:honda-sundiro-card
```

```yaml
type: custom:honda-sundiro-trips-card
```

### 主卡片 (`custom:honda-sundiro-card`) 可选配置参数

主卡片使用 Home Assistant 原生 `--ha-card-background` 与自适应明暗主题变量（自动跟随系统浅色/深色模式），内置 `320px` 高度高德 GCJ-02 / OSM 实时小地图。

| 参数 | 类型 | 默认值 | 说明 |
|---|---|---|---|
| `entity` | string | 自动发现 | 车辆的 `device_tracker.*` 实体 ID（不填则自动匹配首个新大洲本田车辆） |
| `image_entity` | string | 自动匹配 | 可选指定 `image.*` 车辆外观图实体 |
| `title` | string | 车型名称 | 自定义卡片顶部显示的车辆名称 |
| `map_provider` | string | `amap` | 地图瓦片源：`amap`（高德地图 GCJ-02，国内无偏移）或 `osm`（OpenStreetMap WGS-84） |
| `map_zoom` | number | `16` | 地图默认缩放级别（支持 `14`–`18`，卡片内也可点 `+/-` 实时缩放） |
| `show_tires` | boolean | `true` | 是否显示前后轮胎压 |
| `show_map` | boolean | `true` | 是否显示当前位置小地图 |
| `show_stats` | boolean | `true` | 是否显示最近骑行统计 |
| `show_history` | boolean | `true` | 是否支持点击「骑行统计 ›」展开近 90 天历史骑行列表（支持 WebSocket 按需分页浏览全部记录） |
| `history_expanded` | boolean | `false` | 是否默认展开历史骑行列表 |
| `history_limit` | number | `5` | 每页显示的历史骑行条数（`1`–`20`，支持上一页 / 下一页翻页） |

### 行程轨迹卡片 (`custom:honda-sundiro-trips-card`)

仿照主流车联网行程卡片设计，支持多维度筛选与真实 GPS 轨迹回放：
- **时间筛选**：支持 `7 天` / `30 天` / `90 天` 快捷切换，以及「选择月份」下拉列表按月查看（每页 5 条，支持翻页）。
- **日分组与缩略图**：按日期自动折叠/展开分组；每条行程内嵌 `108×72` 高德静态缩略图，并按实时速度渲染速度渐变色轨迹线。
- **轨迹详情回放**：点击任意行程即可展开 `320px` 交互式完整轨迹地图（含起终点标注、速度分段着色、里程/时长/极速/均速与起止地址）。

| 参数 | 类型 | 默认值 | 说明 |
|---|---|---|---|
| `entity` | string | 自动发现 | 车辆的 `device_tracker.*` 实体 ID（不填则自动匹配首个新大洲本田车辆） |
| `title` | string | `行程` | 自定义卡片顶部标题 |
| `map_provider` | string | `amap` | 地图瓦片源：`amap`（高德地图 GCJ-02）或 `osm`（OpenStreetMap WGS-84） |
| `page_size` | number | `5` | 每页显示的行程条数（`1`–`20`） |
| `default_range` | string | `30d` | 默认时间范围：`7d`、`30d` 或 `90d` |

### 分组数据卡片 (`custom:honda-sundiro-stats-card`)

采用与行程卡片一致的圆角框、标题摘要栏及双列格子设计（点击任意数据格可打开对应实体的历史趋势曲线）：

```yaml
type: custom:honda-sundiro-stats-card
mode: vehicle # vehicle（车辆数据）或 riding（行驶数据）
```

| 参数 | 类型 | 默认值 | 说明 |
|---|---|---|---|
| `entity` | string | 自动发现 | 车辆的 `device_tracker.*` 实体 ID（不填则自动匹配） |
| `mode` | string | `vehicle` | 展示分组：`vehicle`（油量/电瓶/胎压/信号/ACC/卫星/定位）或 `riding`（总里程/30天里程与时长/90天次数/最近骑行） |
| `title` | string | 自动 | 自定义卡片顶部标题（默认为 `车辆数据` 或 `行驶数据`） |

---

## 安全接入建议（重要）

> **强烈建议使用副号或车辆共享账号接入！**
>
> 新大洲本田官方云端同一账号通常只允许一个活跃会话（异地登录会返回 `401` 踢掉旧端）。建议在官方「新大洲本田」App 中将车辆共享给备用手机号，并在 Home Assistant 中使用备用手机号登录，避免与日常手机 App 互踢。

---

## 安装方法

### 方法 1：通过 HACS 自定义仓库安装（推荐）

1. 打开 Home Assistant → **HACS** → **集成（Integrations）**；
2. 点击右上角 **⋮ → 自定义存储库（Custom repositories）**；
3. 填入本仓库地址 `https://github.com/ZHOUJUNX/ha-honda-sundiro`，类别选择 **Integration（集成）** 并添加；
4. 搜索 **新大洲本田（Honda Sundiro）** 并下载安装，重启 Home Assistant；
5. 前往 **设置 → 设备与服务 → 添加集成**，搜索 **新大洲本田**，按向导输入手机号与短信验证码即可。

### 方法 2：手动安装

1. 将本仓库中的 `custom_components/honda_sundiro` 文件夹复制到 Home Assistant 配置目录下的 `custom_components/honda_sundiro/`；
2. 重启 Home Assistant；
3. 在 **设置 → 设备与服务 → 添加集成** 中搜索 **新大洲本田** 完成配置。

---

## 更新日志（Changelog）

### v0.3.1
- 新增 4 个只读传感器：`最后定位时间`（`device_time`）、`GPS 卫星数`（`satellites`）、`近 30 天骑行时长`（`month_duration`，单位 `h`）、`近 90 天骑行次数`（`travel_total_rows`），全车共暴露 22 个只读实体。
- 修正云端 `deviceTime` 时间戳时区偏移（按 UTC 还原以匹配北京时间，不再多加 8 小时）。
- 新增内置自动注册卡片 `custom:honda-sundiro-stats-card`（支持 `mode: vehicle`「车辆数据」与 `mode: riding`「行驶数据」），视觉风格与 `custom:honda-sundiro-trips-card` 完全一致，支持点击任意格子打开 HA 历史趋势曲线。

### v0.3.0
- 新增 `GET /app/api/travel/v1/search/gps` 真实 GPS 轨迹点接口、`GET /app/api/travel/v1/ridingInfo` 骑行统计汇总接口，以及 `honda_sundiro/get_travel_gps` WebSocket 指令。
- 新增 `total_mileage`（总里程）与 `month_mileage`（近 30 天里程）只读传感器。
- 主卡片 `custom:honda-sundiro-card` 移除固定蓝色背景，全面支持 Home Assistant 原生浅色/深色（Light/Dark）自适应主题，并将地图高度统一为 `320px`。
- 新增独立行程轨迹卡片 `custom:honda-sundiro-trips-card`，支持 `7 天 / 30 天 / 90 天 + 选择月份` 筛选、按日分组折叠、`108×72` 速度渐变轨迹缩略图、点击展开 `320px` 完整 GPS 轨迹回放与 5 条/页翻页。

### v0.2.0
- 新增通用 `image` 实体（`车辆外观图`），动态读取官方云端 `vehicleImg`，无需硬编码车型列表。
- 新增内置自动注册 Lovelace 卡片 `custom:honda-sundiro-card`（冰蓝渐变外观、油量格数、电瓶电压、纯只读胎压、高德 GCJ-02 / OSM 实时小地图与骑行统计）。
- 新增 `POST /app/api/travel/v1/page` 历史骑行分页接口与 `honda_sundiro/get_travel_history` WebSocket 指令，支持卡片内每页 5 条（可配）按需翻页浏览近 90 天全部骑行记录。
- 规范传感器显示精度（电瓶电压 1 位小数、胎压 2 位小数、油量/信号取整）。

### v0.1.0
- 首个公开版本：图形化短信验证码登录、`401` 单端踢下线自动 Reauth、GCJ-02 → WGS-84 纠偏及 15 个核心只读实体。

---

## English Summary

Unofficial, read-only Home Assistant custom integration for **Sundiro Honda (新大洲本田)** connected motorcycles/scooters (e.g. NS125LA). Features UI-based SMS OTP login, automatic vehicle discovery, 22 read-only entities (including universal `image` entity, odometer/30-day ride duration/90-day trip count/GPS satellites/last location time), three auto-registered Lovelace cards (`custom:honda-sundiro-card` with native Light/Dark theming and a `320px` GCJ-02 Amap / OSM mini-map, `custom:honda-sundiro-trips-card` with `7d/30d/90d/month` filtering and GPS trajectory playback, and `custom:honda-sundiro-stats-card` for grouped vehicle/riding stats), GCJ-02 to WGS-84 GPS conversion, re-authentication flow on session expiry, and zero external dependencies.

## 免责声明 / Disclaimer

本项目为开源社区爱好者制作，与新大洲本田摩托有限公司及其关联公司无任何隶属、合作或背书关系。接口来自公开网络抓包分析，仅供个人学习与家庭自动化只读监控使用，请勿高频轮询（默认 5 分钟）或用于任何商业/未授权用途。
