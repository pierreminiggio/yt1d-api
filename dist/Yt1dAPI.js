"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const puppeteer_1 = __importDefault(require("puppeteer"));
const fs_1 = require("fs");
const path_1 = __importDefault(require("path"));
const FormatPicker_1 = require("./FormatPicker");
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));
const PICK_ATTRIBUTE = 'data-yt1d-pick';
const FORMAT_BUTTONS_SELECTOR = 'button[data-fquality], a[data-fquality], [data-ftype][data-fquality]';
const DOWNLOAD_LINK_SELECTORS = ['#A_downloadUrl', 'a#download-link', 'a.btn-download[href^="http"]'];
class Yt1dAPI {
    constructor() {
        this.puppeteerOptions = {
            args: ['--no-sandbox', '--disable-blink-features=AutomationControlled']
        };
        /** Where the page HTML + screenshot are dumped when something fails (env YT1D_DEBUG_DIR by default) */
        this.debugDir = process.env.YT1D_DEBUG_DIR || null;
        this.formatsTimeout = 45000;
        this.downloadLinkTimeout = 60000;
    }
    async getDownloadLink(videoLink) {
        const browser = await puppeteer_1.default.launch(this.puppeteerOptions);
        let page = null;
        try {
            const pages = await browser.pages();
            page = pages.length > 0 ? pages[0] : await browser.newPage();
            const mainPage = page;
            await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36');
            await page.setViewport({ width: 1366, height: 900 });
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
            await page.goto('https://yt1d.com', { waitUntil: 'domcontentloaded', timeout: 60000 });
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
            await this.clickCandidate(page, best);
            return await this.waitForDownloadUrl(page);
        }
        catch (error) {
            await this.dumpDebug(page);
            throw error;
        }
        finally {
            await browser.close();
        }
    }
    async collectCandidates(page) {
        return await page.evaluate((selector) => {
            const nodes = Array.from(document.querySelectorAll(selector));
            return nodes.map((node, index) => {
                const row = node.closest('tr, li, .row, .list-group-item') || node.parentElement;
                const text = ((node.textContent || '') + ' ' + (row ? row.textContent || '' : '')).replace(/\s+/g, ' ').trim();
                return {
                    index,
                    quality: node.getAttribute('data-fquality'),
                    type: node.getAttribute('data-ftype'),
                    text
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
            if (Date.now() - lastRetry > 12000) {
                lastRetry = Date.now();
                await retrySubmit();
            }
            await sleep(1000);
        }
        throw Error('Timeout while waiting for the format buttons (' + FORMAT_BUTTONS_SELECTOR + ')');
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
                // Last resort : any link pointing to a video file / googlevideo
                const anchors = Array.from(document.querySelectorAll('a[href^="http"]'));
                const direct = anchors.find(anchor => /googlevideo\.com|\.mp4(\?|$)/i.test(anchor.href));
                return direct ? direct.href : null;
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
        try {
            await fs_1.promises.mkdir(this.debugDir, { recursive: true });
            await fs_1.promises.writeFile(path_1.default.join(this.debugDir, 'page.html'), await page.content());
            await page.screenshot({ path: path_1.default.join(this.debugDir, 'page.png'), fullPage: true });
        }
        catch (e) {
            // Debug is best effort
        }
    }
}
exports.default = Yt1dAPI;
