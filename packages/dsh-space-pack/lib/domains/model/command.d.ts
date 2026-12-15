/**
 * 模型域的 `/sp model` 入口。
 *
 * 骨架在 `src/core` 的 `registerSpaceCommand`。本域的 pack 只有会话路由与
 * 至多四档，摘要按「会话路由 / 档位数」说。
 *
 * 与其他三个域不同，绑定**不改变当前会话的模型**：路由在会话创建时写进会话日志。
 * 写后要做的是同步进程级默认模型、并刷新空白会话的模型位，所以结果文本必须如实
 * 说明「新会话生效」。
 */
import { type BindDomain } from '../../core/index.js';
import { type PackPathOptions } from './policy.js';
/** 命令面需要的最小 ctx。 */
export interface CommandContext {
    get(name: string): unknown;
    inject(names: readonly string[], callback: () => void): unknown;
    effect(callback: () => () => void): unknown;
    logger: {
        warn(message: string): void;
    };
}
/**
 * 交给命令面：读视图 + 写绑定。
 *
 * `options` 透传给 policy 的路径解析：生产不传（走 `$DSH_HOME`），测试用它把根目录
 * 钉在临时目录上，不必改全局环境变量——这个包的其它用例在同进程里断言 `DSH_HOME`。
 */
export declare function bindDomain(context: CommandContext, reapply: () => Promise<void>, options?: PackPathOptions): BindDomain;
