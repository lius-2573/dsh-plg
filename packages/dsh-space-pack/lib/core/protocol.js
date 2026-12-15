/**
 * 面板路由的协议。
 *
 * 四个插件各有自己的面板，但请求与响应的形状是同一套：HTTP 恒 200，body 是
 * `{ ok: true, value }` 或 `{ ok: false, error: { code, message } }`。前端只认 code，
 * 非 2xx 会让它丢掉 body。
 *
 * 这几行定义原先在四个 `routes.ts` 里各写一遍，已经漂移过一次：model-pack 的
 * `ErrorCode` 少了 `'unknown-session'`，信封字段叫 `data` 而不是 `value`。
 */
export {};
