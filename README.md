# 订阅与 API 额度

左侧栏的「API 额度」入口打开这个页面。首屏只回答一个问题：**各家的 5 小时、每周、每月窗口各用了百分之多少，累计多少 token**。点任意一行展开细节。

## 数据来源

两类事实分开取，页面上不混为一谈：

| 类型 | 来源 | 用于 |
|---|---|---|
| `windows` | 服务商自己的用量接口 | 5 小时 / 每周 / 每月的已用百分比与重置时间 |
| `local` | `~/.dsh/sessions` 会话日志 | 各家累计、以及三个窗口的本机 token 用量 |

目前接通用量接口的只有 **OpenCode Go**：

```
GET https://opencode.ai/zen/go/v1/usage
Authorization: Bearer <OPENCODE_GO_API_KEY>
→ {"usage":{"rolling":{"status":"ok","percent":1,"resetsAt":"…"},"weekly":{…},"monthly":{…}}}
```

key 通过 DSH 凭据服务解析（`OPENCODE_GO_API_KEY`），不写进配置。结果缓存 60 秒。

## 各家情况

- **OpenCode Go**：三个窗口的百分比直接来自接口。
- **DeepSeek 官方（账号登录）**：显示账户余额。走 Host 的 `ctx.deepseekAccount.getBalance()`，用的是登录授权本身，不需要 API Key，也不需要再登录一次。余额和赠金按币种分开显示，页面名字下方一行是充值余额，展开行里另有赠金。
- **火山引擎 Ark**：显示 AFP 额度。接口是 `POST https://ark.cn-beijing.volcengineapi.com/?Action=GetAFPUsage&Version=2024-01-01`，返回 5 小时 / 近一天 / 近一周 / 近一月的 `Quota` / `Used`（单位 AFP），百分比 = `Used / Quota`。它**只认 IAM Access Key 的 V4 HMAC-SHA256 签名**，推理用的 `ark-...` 套餐 key 会被拒（`InvalidAuthorization`）。

### 配置火山 AK/SK

1. 打开 <https://console.volcengine.com/iam/keymanage> 新建一对 Access Key（只读 `ArkReadOnlyAccess` 就够）。
2. 把两个值存进 DSH 凭据（`~/.dsh/.credentials.yaml` 的 `refs` 段），名字用 `VOLC_ACCESSKEY` 和 `VOLC_SECRETKEY`；也兼容 `VOLC_ACCESS_KEY` / `VOLC_SECRET_KEY` 等别名。
3. 保存后页面下一轮刷新就会拉取；没配置时，展开行会显示「未配置火山 Access Key」。

签名实现见 `volcHeaders()`；`Used` / `Quota` 用字符串返回，按数值比较。

没有接口的服务，三个窗口格子里显示的是「本机 X tokens」——那是用量，不是额度百分比。

## 已停用的路由

Host 半通过 `ctx.llm.listProviders()` 取得当前仍然注册的路由，给不在列表里的服务标 `active: false`。这类服务仍会从历史日志里统计出来，但**页面直接不显示**，合计也不含它们；接口返回值里保留，便于排查。

例如 2026-11-27 停用的 `deepseek-official`（DeepSeek 官方 API Key 路由）就属于这一类。

## 接口

```
GET /quota-board/data.json
```

```json
{
  "generatedAt": 1795707000000,
  "source": "/Users/jun/.dsh/sessions",
  "scanned": { "files": 77, "unreadable": 0 },
  "providers": [
    {
      "id": "opencode-go", "active": true, "name": "OpenCode Go", "auth": "订阅", "known": true,
      "calls": 260, "input": 700000, "output": 200000, "cache": 23000000, "total": 32036810,
      "firstUsed": 1795701000000, "lastUsed": 1795706900000,
      "local": { "fiveHour": 32036810, "weekly": 32036810, "monthly": 32036810 },
      "windows": {
        "fiveHour": { "percent": 1, "status": "ok", "resetsAt": "2026-11-26T16:30:27.000Z" },
        "weekly": { "percent": 0, "status": "ok", "resetsAt": "2026-11-30T00:00:00.000Z" },
        "monthly": { "percent": 0, "status": "ok", "resetsAt": "2026-12-26T10:26:55.000Z" }
      },
      "windowsError": null,
      "balance": null,
      "models": [{ "model": "deepseek-v4.1-flash", "calls": 260 }]
    }
  ],
  "totals": { "calls": 5091, "input": 13820116, "output": 4837052, "cache": 903820672, "total": 922477840 }
}
```

`windows` 为 `null` 表示该服务没有可用的用量接口；`windowsError` 说明为什么取不到。`active` 为 `false` 表示该路由已不在运行中的 LLM 服务里（被禁用），`totals` 只累计 `active` 的服务。

## 页面行为

- 打开时拉一次，之后每 30 秒、以及切回标签页时刷新；右上角有「刷新」和更新时间。
- 百分比格：进度条 + 「已用 X% · 余 Y%」+ 重置时间；≥80% 时进度条转为警示色。
- 点一行展开：调用次数、输入/输出/缓存、首次与最近使用、模型分布、数据来源、接口报错。
- 拉取失败时保留上次数据并显示「重试」。

## 实现说明

会话日志是逐批追加的**多帧 zstd** 拼接文件，`node:zlib` 的 `zstdDecompressSync` 只解第一帧。Host 半先扫描帧边界（帧头 + 3 字节块头逐块跳过），再逐帧解压拼接，等价于 `zstd -dc`。解析结果按文件 mtime + size 缓存：首次全量约 1.5 秒，之后十几毫秒。

旧版本写入浏览器 `localStorage` 的手工记录已不再读取。
