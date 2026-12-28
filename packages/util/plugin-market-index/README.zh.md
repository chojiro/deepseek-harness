---
description: "供 DSH 读取器和索引生成器使用的插件市场索引格式 1 校验与安装参数。"
kind: "package-library"
---

# dsh-plugin-market-index

[English](README.md) | 中文

## 概述

插件市场索引格式 1 的校验器，没有运行时依赖。插件市场索引是一份 JSON 文件，列出可安装的 DSH 组合包（bundle）及其展示元数据。[索引格式参考](../../../docs/user/guide/plugin-market.zh.md#index-format)定义该文档；本包是其可执行的规则集。DSH 的 [`dsh-plugin-market`](../../boot/plugin-market/README.zh.md) 用它读取索引，索引生成器在发布前用它校验输出。

## 目录

- [使用本包](#use-this-package)
- [API](#api)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

本包是库，不是服务或插件：没有 `ctx`、没有注册、没有状态，也没有 I/O。

先把获取到的文档解析为 JSON，再把该值和读取它的 URL 传给 `parseMarketIndex`。遇到第一条被违反的规则时，它抛出 `MarketIndexError`，并附带违规值的 JSON 路径。成功的结果会丢弃格式未定义的成员，用空值填充缺失的 `metadata` 分组、`keywords`、`labels`、`sortKeys` 和 `engines`，并按 SemVer 优先级降序排列每个插件的 `versions`。

对于 HTTP 或 HTTPS 索引，解析器以索引 URL 为基准解析相对 `icon` 引用。对于 `git+https` 和 `git+ssh` 索引，图标必须使用 HTTPS 绝对 URL 或 base64 数据 URL。

在插件元数据中，`null` 表示不可用：元数据对象及其字段按缺省输入归一化，值为 null 的排序值会被省略。数值零会被保留。生成器省略不可用的元数据和值。未知的对象字段会被忽略，但已声明的映射条目、已知字段和来源判别字段仍会校验。

使用 `marketInstallTarget(name, version)` 安装一个版本：它返回精确的 pnpm spec（npm 为 `name@version`，Git 为固定到提交、可带 `path:` 参数的 `git+https` URL，归档源为精确的 HTTPS 归档 URL），该版本指定了 registry 时还返回首先询问的 registry。归档源还声明 `sizeBytes` 和小写 `sha256`；安装目标会返回该 URL 与校验元数据。归档 URL 必须以 `.tgz` 或 `.tar.gz` 结尾，使用不含凭据、查询或片段的 HTTPS，且不得使用 `latest`；声明的归档大小上限为 `MAX_ARCHIVE_BYTES`。`archivePinProblem(pin)` 对其他信任边界收到的归档应用相同规则。

-----

<a id="api"></a>
## API

```ts
import { archivePinProblem, MarketIndexError, marketInstallTarget, parseMarketIndex } from '@deepseek-ai/dsh-plugin-market-index'
import { gitMarketIndexSource, isGitMarketIndexSourceAddress, parseGitMarketIndexSource } from '@deepseek-ai/dsh-plugin-market-index/source'
```

| 导出 | 作用 |
|---|---|
| `parseMarketIndex(value, indexUrl)` | 经过校验的 `MarketIndex`；遇到第一条被违反的规则时抛出 `MarketIndexError`。 |
| `marketInstallTarget(name, version)` | 安装该精确版本的 `{ spec, registry?, archive? }`；归档源的 `archive` 携带 URL、字节长度和 SHA-256。 |
| `archivePinProblem(pin)` | 通过时返回 `undefined`，否则返回归档源固定信息违反的第一条规则。 |
| `MarketIndexError` | 携带 `path` 和 `reason` 的校验失败。 |
| `MAX_INLINE_ICON_BYTES` | 内联 `data:` 图标解码后载荷的最大字节数，即 32 KiB。 |
| `MAX_ARCHIVE_BYTES` | 声明的归档字节长度上限，即 256 MiB。 |
| `parseGitMarketIndexSource(input)` | 规范的 Git 索引地址、Git 远端和文件位置。 |
| `gitMarketIndexSource(input, path?, ref?)` | 从粘贴的仓库链接和可选的文件位置生成规范的 Git 索引地址。 |
| `isGitMarketIndexSourceAddress(input)` | 地址是否指向 Git 仓库。 |
| `MarketIndex`, `MarketPlugin`, `MarketVersion`, `MarketEngines`, `MarketSource`, `ArchivePin`, `MarketArchiveSource`, `MarketRepository`, `MarketIndexMetadata`, `MarketPluginMetadata`, `MarketDeclaration`, `MarketSortKeyDeclaration`, `MarketInstallTarget` | 经过校验的记录类型。 |

<a id="model-experience"></a>
## 模型体验

间接存在：通过 `dsh-plugin-market`，其 `plugin_market` 工具把经过校验的插件返回给模型。

#### KV Cache 影响

本包自身没有。携带插件的工具结果决定其请求的缓存行为。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- **不检查生成器义务**——校验器无法验证 `name`、`version`、`publishTimestamp`、`engines.dsh` 或展示字段是否与其描述的包一致，也无法验证该包是否声明了组合包。
- **此处不校验归档元数据对应的字节**——安装器必须在安装前强制校验声明的字节长度和 SHA-256。
- **没有文档大小上限**——调用方在解析前限制索引文档的大小。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者的工作上下文——点击展开</summary>

无。

</details>
