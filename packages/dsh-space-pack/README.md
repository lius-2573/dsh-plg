# @dreanzy/dsh-space-pack

> **Fork `lius-2573/dsh-plg` · `0.4.0-model.1`**：仅装配 `model` 域，兼容目标为 DSH `0.3.0-rc.4` 与 `0.4.0-rc.1`。前端和服务端均已预编译。本分支不装配技能、MCP 和插件管理。

在设置 → **Space Pack** 编辑会话模型、推理强度、最多四档子代理路由及其备选。工作区页和输入栏入口都可切换绑定；`/sp model` 列名册，`/sp model <名称>` 绑定，`/sp model default` 恢复默认。

## 兼容与升级

配置仍在 `$DSH_HOME/packs/model/`：`packs.json`（含可编辑的 `default`）、`prompts.json`、`workspaces.json`。域开关保存在 `$DSH_HOME/packs/space/settings.json`。升级或回退前备份这些文件。**不在启动、试算或普通绑定时写宿主默认模型**；启用模型域时，只有明确更改 `default` 的会话路由才会同步进程默认值。已开始轮次的会话保留主模型。

`workspaces.json` 仍为 v1，新增 `workspaceBindings`，不批量迁移或删掉旧 `bindings`：

```json
{ "version": 1, "bindings": { "/example": "p1" }, "workspaceBindings": { "id-a": "p2", "id-b": "default" } }
```

- ID 优先。显式默认和失效 ID 均回落到 `default`，不穿透到目录。0.4 未挂接会话不猜工作区；同目录多个工作区、主目录不可确认、会话跨目录移入时均不继承旧目录值。旧版只有目录的宿主保留原读写行为。原插件不认识新字段，降级后不要用旧插件写绑定表。
- 只有配置了档位且宿主支持 `spawn` 时才注册 `subagent_tier`，再尝试屏蔽普通 `subagent`；`subagent_fork` 保留。子任务按父会话归属选档，`cwd` 不参与选模。仅在启动前探测失败时切备选，启动失败不重派。远程执行宿主请省略 `cwd`。
- **固定档位和自由点名是两套配置**。用户保存的档位决定首选、备选与推理强度，独立于宿主自由选模的 `allowedModels`。请仅配置允许该工作区委派的路由。`subagent_tier` 只接受 `tier`、`prompt` 以及可选的 `label`、`name`、`cwd`，拒绝传入模型、推理强度、`agentOptions`、`channel` 等覆盖项。插件不读写自由选模白名单，普通选模仍由宿主控制。

## 验证

在本包目录运行 `pnpm typecheck && pnpm test && pnpm build && pnpm e2e`。包级 e2e 用临时 HOME 和 DSH_HOME、合成注册表与模型，直接调用实际注册的 HTTP 处理器，不启动服务、不读取凭据。不能替代双版本真实宿主的安装和联调。
