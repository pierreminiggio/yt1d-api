export interface ProxyConfig {
    /** Value for Chromium's --proxy-server (no credentials) */
    server: string;
    username: string | null;
    password: string | null;
}
export declare function parseProxy(raw: string | undefined | null): ProxyConfig | null;
