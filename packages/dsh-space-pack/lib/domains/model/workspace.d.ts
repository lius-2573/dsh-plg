/** cwd 用于显示；只有 legacyCwd 才能读取旧绑定。两者不能互换。 */
export interface WorkspaceScope {
    readonly workspaceId?: string;
    readonly cwd: string | null;
    readonly legacyCwd: string | null;
    readonly title?: string;
}
export interface RegistryContext {
    get(name: string): unknown;
}
/** 每次决策只取一次内存快照。不用 resolveByPath：0.4 返回首个命中，不能证明唯一。 */
export declare function workspaceIndex(context?: RegistryContext): {
    bySession: (sessionId: string, cwd: string | null) => WorkspaceScope;
    byDirectory: (cwd: string | null) => WorkspaceScope;
    byId: (id: string) => WorkspaceScope | undefined;
    rows: WorkspaceScope[] | undefined;
};
export declare function validId(id: unknown): id is string;
