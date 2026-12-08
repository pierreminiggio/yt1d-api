"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const puppeteer_1 = __importDefault(require("puppeteer"));
const fs_1 = require("fs");
const path_1 = __importDefault(require("path"));
const ProxyConfig_1 = require("./ProxyConfig");
const DebugLog_1 = require("./DebugLog");
const FormatPicker_1 = require("./FormatPicker");
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));
const PICK_ATTRIBUTE = 'data-yt1d-pick';
const FORMAT_BUTTONS_SELECTOR = 'button[data-fquality], a[data-fquality], [data-ftype][data-fquality]';
const DOWNLOAD_LINK_SELECTORS = ['#A_downloadUrl', '#myModal a[href^="http"]'];
class Yt1dAPI {
    constructor() {
        this.puppeteerOptions = {
            args: ['--no-sandbox', '--disable-blink-features=AutomationControlled'],
            // The Cloudflare check is much more likely to pass in a real (headed) Chrome : run it under xvfb in CI
            headless: process.env.YT1D_HEADLESS !== 'false'
        };
        /** Where the page HTML + screenshot are dumped when something fails (env YT1D_DEBUG_DIR by default) */
        this.debugDir = process.env.YT1D_DEBUG_DIR || null;
        this.lastCaptchaClick = 0;
        this.log = new DebugLog_1.DebugLog();
        this.formatsTimeout = 90000;
        this.downloadLinkTimeout = 60000;
        /** HTTP(S)/SOCKS5 proxy used by the browser, e.g. http://user:pass@host:port (env YT1D_PROXY by default) */
        this.proxy = process.env.YT1D_PROXY || null;
    }
    async getDownloadLink(videoLink) {
        const proxy = (0, ProxyConfig_1.parseProxy)(this.proxy);
        const launchOptions = {
            ...this.puppeteerOptions,
            args: [...(this.puppeteerOptions.args || []), ...(proxy ? ['--proxy-server=' + proxy.server] : [])]
        };
        const browser = await puppeteer_1.default.launch(launchOptions);
        let page = null;
        try {
            const pages = await browser.pages();
            page = pages.length > 0 ? pages[0] : await browser.newPage();
            const mainPage = page;
            await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36');
            if (proxy && proxy.username) {
                await page.authenticate({ username: proxy.username, password: proxy.password || '' });
            }
            await page.setViewport({ width: 1366, height: 900 });
            await page.evaluateOnNewDocument(() => {
                Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
            });
            // The site opens ad popups on clicks, they steal the focus and hide the results
            browser.on('targetcreated', async (target) => {
                try {
                    const popup = await target.page();
                    if (popup && popup !== mainPage) {
                        await popup.close();
                    }
                }
                catch (e) {
                    // The popup may already be closed
                }
            });
            this.log = new DebugLog_1.DebugLog();
            this.log.add('proxy', (0, DebugLog_1.redactProxy)(this.proxy));
            this.attachLogging(page);
            await page.goto('https://yt1d.com', { waitUntil: 'domcontentloaded', timeout: 60000 });
            await this.logExitIp(page);
            const urlInputSelector = '#txt-url';
            await page.waitForSelector(urlInputSelector, { timeout: 30000 });
            await page.click(urlInputSelector, { clickCount: 3 });
            await page.type(urlInputSelector, videoLink);
            const submitButtonSelector = '#btn-submit';
            await page.waitForSelector(submitButtonSelector, { timeout: 30000 });
            await page.click(submitButtonSelector);
            const candidates = await this.waitForFormats(page, async () => {
                // Results sometimes don't show up on the first click
                try {
                    await page.click(submitButtonSelector);
                }
                catch (e) {
                    // Button may be gone since results are displayed
                }
            });
            const best = (0, FormatPicker_1.pickBestMp4)(candidates);
            if (!best) {
                throw Error('No mp4 format found. Formats seen: ' + JSON.stringify(candidates));
            }
            // Rows that are direct links (usually 360p) need no processing
            if (best.href) {
                return best.href;
            }
            try {
                await this.clickCandidate(page, best);
                return await this.waitForDownloadUrl(page);
            }
            catch (processingError) {
                const direct = (0, FormatPicker_1.pickBestDirect)(candidates);
                if (direct && direct.href) {
                    return direct.href;
                }
                throw processingError;
            }
        }
        catch (error) {
            await this.dumpDebug(page);
            throw error;
        }
        finally {
            await browser.close();
        }
    }
    attachLogging(page) {
        page.on('console', message => {
            if (['error', 'warning'].includes(message.type())) {
                this.log.add('console.' + message.type(), message.text());
            }
        });
        page.on('pageerror', (error) => this.log.add('pageerror', String(error && error.message ? error.message : error)));
        page.on('requestfailed', request => {
            const failure = request.failure();
            this.log.add('request.failed', request.url() + ' ' + (failure ? failure.errorText : ''));
        });
        page.on('response', response => {
            const url = response.url();
            if (response.status() >= 400 || /turnstile|challenges\.cloudflare/i.test(url)) {
                this.log.add('response.' + response.status(), url);
            }
        });
    }
    /** Tells which IP the target site sees (proves whether the proxy is really used) */
    async logExitIp(page) {
        try {
            const ip = await page.evaluate(async () => {
                const response = await fetch('https://api.ipify.org');
                return await response.text();
            });
            this.log.add('exit-ip', ip);
        }
        catch (e) {
            this.log.add('exit-ip', 'unknown (' + (e && e.message ? e.message : e) + ')');
        }
    }
    async collectCandidates(page) {
        return await page.evaluate((selector) => {
            const nodes = Array.from(document.querySelectorAll(selector));
            return nodes.map((node, index) => {
                const row = node.closest('tr, li, .row, .list-group-item') || node.parentElement;
                const text = ((node.textContent || '') + ' ' + (row ? row.textContent || '' : '')).replace(/\s+/g, ' ').trim();
                const href = node.tagName === 'A' ? node.href : '';
                return {
                    index,
                    quality: node.getAttribute('data-fquality'),
                    type: node.getAttribute('data-ftype'),
                    text,
                    href: href && /^https?:/.test(href) ? href : null
                };
            });
        }, FORMAT_BUTTONS_SELECTOR);
    }
    async waitForFormats(page, retrySubmit) {
        const start = Date.now();
        let lastRetry = start;
        while (Date.now() - start < this.formatsTimeout) {
            await page.evaluate(() => window.scrollBy(0, 500));
            const candidates = await this.collectCandidates(page);
            if (candidates.length > 0) {
                return candidates;
            }
            await this.tryPassCloudflareCheck(page);
            if (Date.now() - lastRetry > 12000) {
                lastRetry = Date.now();
                await retrySubmit();
            }
            await sleep(1000);
        }
        const challenge = await page.evaluate(() => !!document.querySelector('#captchaContainer iframe, .cf-turnstile'));
        throw Error('Timeout while waiting for the format buttons (' + FORMAT_BUTTONS_SELECTOR + '). '
            + 'Cloudflare check still displayed : ' + (challenge ? 'yes' : 'no'));
    }
    /**
     * The results list is replaced by a Cloudflare Turnstile check until it is passed.
     * It's usually automatic, but when the checkbox is shown we click it.
     */
    async tryPassCloudflareCheck(page) {
        const now = Date.now();
        if (now - this.lastCaptchaClick < 5000) {
            return;
        }
        try {
            const frame = await page.$('#captchaContainer iframe, .cf-turnstile iframe');
            if (!frame) {
                return;
            }
            const box = await frame.boundingBox();
            if (!box || box.width < 50) {
                return;
            }
            this.lastCaptchaClick = now;
            await page.mouse.click(box.x + 30, box.y + box.height / 2, { delay: 80 });
        }
        catch (e) {
            // The widget may be re-rendering
        }
    }
    async clickCandidate(page, candidate) {
        await page.evaluate((selector, index, attribute) => {
            const node = document.querySelectorAll(selector)[index];
            if (!node) {
                throw Error('Format button disappeared');
            }
            node.setAttribute(attribute, '1');
            node.scrollIntoView({ block: 'center' });
        }, FORMAT_BUTTONS_SELECTOR, candidate.index, PICK_ATTRIBUTE);
        let tries = 3;
        let lastError = null;
        while (tries > 0) {
            try {
                await page.click('[' + PICK_ATTRIBUTE + ']');
                return;
            }
            catch (e) {
                tries--;
                lastError = e;
                await sleep(3000);
            }
        }
        throw lastError !== null && lastError !== void 0 ? lastError : Error('Error while clicking');
    }
    async waitForDownloadUrl(page) {
        const start = Date.now();
        while (Date.now() - start < this.downloadLinkTimeout) {
            const url = await page.evaluate((selectors) => {
                for (const selector of selectors) {
                    const element = document.querySelector(selector);
                    const href = element ? element.href : '';
                    if (href && /^https?:/.test(href) && href !== location.href && !href.endsWith('#')) {
                        return href;
                    }
                }
                return null;
            }, DOWNLOAD_LINK_SELECTORS);
            if (url) {
                return url;
            }
            await sleep(1000);
        }
        throw Error('No Download URL found');
    }
    async dumpDebug(page) {
        if (!this.debugDir || !page) {
            return;
        }
        console.error('--- yt1d debug log ---\n' + this.log.toString() + '\n--- end ---');
        try {
            await fs_1.promises.mkdir(this.debugDir, { recursive: true });
            await fs_1.promises.writeFile(path_1.default.join(this.debugDir, 'page.html'), await page.content());
            await fs_1.promises.writeFile(path_1.default.join(this.debugDir, 'network.log'), this.log.toString() + '\n');
            await page.screenshot({ path: path_1.default.join(this.debugDir, 'page.png'), fullPage: true });
        }
        catch (e) {
            // Debug is best effort
        }
    }
}
exports.default = Yt1dAPI;
