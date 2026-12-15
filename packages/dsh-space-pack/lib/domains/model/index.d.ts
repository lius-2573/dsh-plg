/**
 * Model Pack（model-pack）：装配入口。
 *
 * 职责只有三件：装监听器、按运行期能力注册面板路由、统一释放。
 * 业务全在纯模块里——`policy` 求值、`tools` 定义档位工具、`prompt` 生成段文本、
 * `routes` 处理请求。编排顺序见 `hooks.ts` 与 spec §6.1。
 */
import { installHooks } from './hooks.js';
import { type BindDomain } from '../../core/index.js';
import type { DomainOptions } from '../../domain.js';
/** 插件名，同时是 bundle patch 的 entry id。 */
export declare const name = "model-pack";
/**
 * 硬依赖只有 tools。
 *
 * `subagents` / `connection` / `systemPrompt` / `agents` / `llm` 全部走运行期
 * `ctx.get` 探测，缺了按 spec §6.4 降级（照 dsh-plugin-manager 的做法）：
 * 没有子智能体插件时插件仍要能装配，否则一个面板就能拖垮整个会话创建。
 */
export declare const inject: string[];
export declare function apply(ctx: unknown, options?: DomainOptions): ReturnType<typeof installHooks> & {
    bind: BindDomain;
};
