/**
 * 每个主体的装配记账。
 *
 * 三个不变式住在这里：同一个 key 的上一轮落地没完就不开始下一轮；新一轮先释放
 * 上一轮的资源；落地失败退回「没有资源」，而不是留下半份。调用方只提供「这一轮怎么
 * 算、怎么落地」，并自己决定计划没变时就别调进来。
 */
export type Dispose = () => void;
export interface Reconciler {
    /**
     * 重算并落地。返回 true 表示这一轮的资源已生效（或本来就不需要资源）。
     * 失败时返回 false：上一轮已被释放，此刻这个主体没有资源。
     */
    apply(key: string, build: () => Dispose | null): Promise<boolean>;
    /** 释放并忘记这个 key 的资源（主体销毁时用）。 */
    release(key: string): void;
}
export declare function createReconciler(warn: (message: string) => void): Reconciler;
