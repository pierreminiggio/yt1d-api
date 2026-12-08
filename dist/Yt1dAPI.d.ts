import { BrowserConnectOptions, BrowserLaunchArgumentOptions, LaunchOptions, Product } from 'puppeteer';
declare type PuppeteerOptions = LaunchOptions & BrowserLaunchArgumentOptions & BrowserConnectOptions & {
    product?: Product;
    extraPrefsFirefox?: Record<string, unknown>;
};
export default class Yt1dAPI {
    puppeteerOptions: PuppeteerOptions;
    /** Where the page HTML + screenshot are dumped when something fails (env YT1D_DEBUG_DIR by default) */
    debugDir: string | null;
    private lastCaptchaClick;
    private log;
    formatsTimeout: number;
    downloadLinkTimeout: number;
    /** HTTP(S)/SOCKS5 proxy used by the browser, e.g. http://user:pass@host:port (env YT1D_PROXY by default) */
    proxy: string | null;
    getDownloadLink(videoLink: string): Promise<string>;
    private attachLogging;
    /** Tells which IP the target site sees (proves whether the proxy is really used) */
    private logExitIp;
    private collectCandidates;
    private waitForFormats;
    /**
     * The results list is replaced by a Cloudflare Turnstile check until it is passed.
     * It's usually automatic, but when the checkbox is shown we click it.
     */
    private tryPassCloudflareCheck;
    private clickCandidate;
    private waitForDownloadUrl;
    private dumpDebug;
}
export {};
