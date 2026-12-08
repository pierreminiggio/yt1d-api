import { BrowserConnectOptions, BrowserLaunchArgumentOptions, LaunchOptions, Product } from 'puppeteer';
declare type PuppeteerOptions = LaunchOptions & BrowserLaunchArgumentOptions & BrowserConnectOptions & {
    product?: Product;
    extraPrefsFirefox?: Record<string, unknown>;
};
export default class Yt1dAPI {
    puppeteerOptions: PuppeteerOptions;
    /** Where the page HTML + screenshot are dumped when something fails (env YT1D_DEBUG_DIR by default) */
    debugDir: string | null;
    formatsTimeout: number;
    downloadLinkTimeout: number;
    getDownloadLink(videoLink: string): Promise<string>;
    private collectCandidates;
    private waitForFormats;
    private clickCandidate;
    private waitForDownloadUrl;
    private dumpDebug;
}
export {};
