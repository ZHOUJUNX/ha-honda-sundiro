# 新大洲本田 Home Assistant 集成 (`ha-honda-sundiro`)

[![HACS Custom](https://img.shields.io/badge/HACS-Custom-orange.svg)](https://github.com/hacs/integration)
[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](LICENSE)
![Home Assistant](https://img.shields.io/badge/Home%20Assistant-2024.11%2B-41BDF5)

非官方的 **新大洲本田（Sundiro Honda）** 车联网 Home Assistant 自定义集成（适用于支持 4G T-BOX 的车型，如 **NS125LA** 等）。支持图形化 **短信验证码登录**、自动发现名下/共享车辆，并以**纯只读**方式展示油量、电瓶电压、胎压、骑行统计与定位。

---

## 功能特性

- **图形化短信登录**：在 Home Assistant UI 中输入手机号、接收短信验证码即可完成登录，无需手动抓包提取 Token。
- **纯只读设计**：仅调用只读查询接口，不提供、不触发任何远程控车或锁车指令。
- **自动重新认证**：新大洲本田采用单端登录策略；当 Token 失效或被其他设备踢下线时，自动触发 Home Assistant 原生「重新认证」短信弹窗。
- **零外部依赖**：仅使用 Home Assistant 内置 `aiohttp`，无需安装额外 Python 依赖包。

### 暴露实体（每辆车）

| 实体类型 | 指标名称 | 单位 / 说明 |
|---|---|---|
| `sensor` | 电瓶电压 | `V` |
| `sensor` | 剩余油量 | `%`（根据 `fuelCap / fuelTotalCap` 计算） |
| `sensor` | 油量格数 | `格` |
| `sensor` | 前轮胎压 / 后轮胎压 | `bar`（自动由 kPa 换算） |
| `sensor` | 4G 信号 | `格` |
| `sensor` | 最近骑行里程 | `km` |
| `sensor` | 最近骑行均速 / 极速 | `km/h` |
| `sensor` | 最近骑行时长 | `min` |
| `sensor` | 停放位置 | 详细地址文本 |
| `sensor` | 最后骑行时间 | 字符串时间戳 |
| `binary_sensor` | ACC 通电状态 / 启动状态 | 开启 / 关闭 |
| `device_tracker` | 车辆位置 | GPS 坐标（已自动由 GCJ-02 纠偏为 WGS-84） |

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

## English Summary

Unofficial, read-only Home Assistant custom integration for **Sundiro Honda (新大洲本田)** connected motorcycles/scooters (e.g. NS125LA). Features UI-based SMS OTP login, automatic vehicle discovery, GCJ-02 to WGS-84 GPS conversion, re-authentication flow on session expiry, and zero external dependencies.

## 免责声明 / Disclaimer

本项目为开源社区爱好者制作，与新大洲本田摩托有限公司及其关联公司无任何隶属、合作或背书关系。接口来自公开网络抓包分析，仅供个人学习与家庭自动化只读监控使用，请勿高频轮询（默认 5 分钟）或用于任何商业/未授权用途。
