/**
 * 释放 `dispose`；同一函数第二次进来直接返回 `undefined`，不调用。
 *
 * 返回值是第一次调用时 `dispose()` 的返回值原样透传（可能是 Promise，让调用方决定怎么吞）；
 * 被去重的那次返回 `undefined`。
 */
export declare function releaseOnce(dispose: () => unknown): unknown;
