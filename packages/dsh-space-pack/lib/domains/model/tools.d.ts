/**
 * 档位委派工具 `subagent_tier`（spec §6.2 的五步执行、§6.4 的降级矩阵）。
 *
 * 这一层只做「按档位把独立任务派出去」：解析 pack → 取该档路由链 → 逐条探测
 * `llm.resolveCallConfig` → 通过则 `subagents.startActivation`。探测失败是
 * **确定性失败**，可以前进到备选；子任务自己跑挂了不是确定性失败，不换模型重跑。
 *
 * 与编排层的边界：本文件不 `restrict`、不订阅事件、不注入提示词段。注册成功之后
 * 由编排层决定是否 deny 官方 `subagent`（顺序反过来会让模型完全失去委派能力）。
 *
 * 工具定义不走 `@deepseek-ai/dsh-tools` 的 `defineTool`：那个包不是本包的依赖，
 * 而 package.json 不在本 ticket 的改动范围内。这里直接构造 `defineTool` 产出的
 * 同形状对象（`parameters` 与 `output.schema` 都是原始 JSON Schema），
 * 宿主 `tools.register()` 只读 `name` / `output` / `parameters`，形状一致即可。
 */
import type { ResolvedPack } from './policy.js';
/** 工具名。编排层与提示词段都按这个名字引用。 */
export declare const TIER_TOOL_NAME = "subagent_tier";
/** 工具描述的 token 预算（spec §6.3）。与段的预算分开断言：两处各有上限。 */
export declare const TIER_DESCRIPTION_MAX_TOKENS = 200;
/** 编排层注入的依赖。签名由编排层按此调用，不得改名。 */
export interface TierToolDeps {
    /** 解析 cwd 当前生效的 pack；由编排层注入，测试用替身 */
    resolveFor(cwd: string | null): Promise<ResolvedPack>;
    /** 宿主 llm 服务，只用 resolveCallConfig */
    llm: {
        resolveCallConfig(sel: unknown): {
            provider: string;
            model: string;
        };
    } | undefined;
    /** 宿主 subagents 服务，只用 startActivation 与 providerOf/能力探测 */
    subagents: Record<string, unknown> | undefined;
    logger: {
        warn(message: string): void;
    };
}
/** 能力探测结果。面板按 `subagents` / `agentOptions` 两格置灰或标红。 */
export interface TierSupport {
    readonly subagents: boolean;
    readonly agentOptions: boolean;
    readonly reason?: string;
}
/**
 * 工具描述文本（含四档表，只列当前 pack 里配了首选的档）。
 *
 * 无可用档位时返回 `null`：编排层据此不注册工具、不注入提示词段、也不 deny 官方
 * `subagent`——留着官方工具总比让模型彻底不能委派好。
 */
export declare function describeTiers(resolved: ResolvedPack): string | null;
/**
 * 宿主是否支持档位委派（供面板显示）。
 *
 * 三格全过才注册：服务存在、`startActivation` 是函数、provider 公布
 * `capabilities.agentOptions === true`。任何一步失败都只返回原因，不抛。
 */
export declare function probeSupport(deps: TierToolDeps): TierSupport;
/**
 * 注册到该 agent 作用域。返回 disposer；能力不足返回 `null`（不抛）。
 *
 * 注册是同步的，而 pack 解析是异步的，所以描述与 `tier` 枚举先给出厂四档表，
 * 注册后立刻异步刷新成该 agent 实际 pack 的档位。调用方应当先用 `describeTiers`
 * 判断「有没有可用档」，没有就不调用本函数——注册之后再撤销，会让已经 deny 掉
 * 官方 `subagent` 的模型两个工具都没有。
 */
export declare function registerTierTool(agent: unknown, deps: TierToolDeps, known?: TierSupport): (() => void) | null;
