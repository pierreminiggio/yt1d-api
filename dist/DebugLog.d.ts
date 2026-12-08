export declare class DebugLog {
    private maxEntries;
    private maxLength;
    private entries;
    constructor(maxEntries?: number, maxLength?: number);
    add(kind: string, text: string): void;
    toString(): string;
}
/** Proxy address safe to print in logs (no credentials) */
export declare function redactProxy(raw: string | null | undefined): string;
