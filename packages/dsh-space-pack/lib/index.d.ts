/**
 * Space Pack：四个域的装配入口。
 *
 * 一条 entry 装四个域，整包同装同卸。域内部的装配逻辑留在各自目录；这里只做三件
 * 事：读域开关、按开关把四个域装配起来、注册域开关自己的读写路由。
 *
 * 路由与开关的分工（见 ADR-0023）：
 * - 四个域自己的 `/api/*-pack/*` 始终注册——它们是**配置面**，关掉的域仍要能配。
 * - 域开关的读写住在 `/api/space-pack/{settings,apply}`，它必须在四域都关掉时仍可用，
 *   否则关掉之后就再也打不开了。
 */
/** 插件名，同时是 bundle patch 的 entry id。 */
export declare const name = "space-pack";
/** 当前仅挂载 model 域所需的硬依赖。 */
export declare const inject: readonly ["agents", "tools"];
export declare function apply(ctx: unknown): void;
