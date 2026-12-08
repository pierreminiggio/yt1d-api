import puppeteer, { Browser, BrowserConnectOptions, BrowserLaunchArgumentOptions, LaunchOptions, Page, Product } from 'puppeteer'
import { promises as fs } from 'fs'
import path from 'path'
import { parseProxy } from './ProxyConfig'
import { DebugLog, redactProxy } from './DebugLog'
import { FormatCandidate, pickBestDirect, pickBestMp4 } from './FormatPicker'

type PuppeteerOptions = LaunchOptions & BrowserLaunchArgumentOptions & BrowserConnectOptions & {
    product?: Product;
    extraPrefsFirefox?: Record<string, unknown>;
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

const PICK_ATTRIBUTE = 'data-yt1d-pick'
const FORMAT_BUTTONS_SELECTOR = 'button[data-fquality], a[data-fquality], [data-ftype][data-fquality]'
const DOWNLOAD_LINK_SELECTORS = ['#A_downloadUrl', '#myModal a[href^="http"]']

export default class Yt1dAPI {

    public puppeteerOptions: PuppeteerOptions = {
        args: ['--no-sandbox', '--disable-blink-features=AutomationControlled'],
        // The Cloudflare check is much more likely to pass in a real (headed) Chrome : run it under xvfb in CI
        headless: process.env.YT1D_HEADLESS !== 'false'
    }

    /** Where the page HTML + screenshot are dumped when something fails (env YT1D_DEBUG_DIR by default) */
    public debugDir: string | null = process.env.YT1D_DEBUG_DIR || null

    private lastCaptchaClick = 0
    private log = new DebugLog()

    public formatsTimeout = 90000
    public downloadLinkTimeout = 60000

    /** HTTP(S)/SOCKS5 proxy used by the browser, e.g. http://user:pass@host:port (env YT1D_PROXY by default) */
    public proxy: string | null = process.env.YT1D_PROXY || null

    async getDownloadLink(videoLink: string): Promise<string>
    {
        const proxy = parseProxy(this.proxy)
        const launchOptions = {
            ...this.puppeteerOptions,
            args: [...(this.puppeteerOptions.args || []), ...(proxy ? ['--proxy-server=' + proxy.server] : [])]
        }
        const browser = await puppeteer.launch(launchOptions)
        let page: Page | null = null

        try {
            const pages = await browser.pages()
            page = pages.length > 0 ? pages[0] : await browser.newPage()
            const mainPage = page

            await page.setUserAgent(
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
            )
            if (proxy && proxy.username) {
                await page.authenticate({username: proxy.username, password: proxy.password || ''})
            }

            await page.setViewport({width: 1366, height: 900})
            await page.evaluateOnNewDocument(() => {
                Object.defineProperty(navigator, 'webdriver', {get: () => undefined})
            })

            // The site opens ad popups on clicks, they steal the focus and hide the results
            browser.on('targetcreated', async target => {
                try {
                    const popup = await target.page()
                    if (popup && popup !== mainPage) {
                        await popup.close()
                    }
                } catch (e) {
                    // The popup may already be closed
                }
            })

            this.log = new DebugLog()
            this.log.add('proxy', redactProxy(this.proxy))
            this.attachLogging(page)

            await page.goto('https://yt1d.com', {waitUntil: 'domcontentloaded', timeout: 60000})
            await this.logExitIp(page)

            const urlInputSelector = '#txt-url'
            await page.waitForSelector(urlInputSelector, {timeout: 30000})
            await page.click(urlInputSelector, {clickCount: 3})
            await page.type(urlInputSelector, videoLink)

            const submitButtonSelector = '#btn-submit'
            await page.waitForSelector(submitButtonSelector, {timeout: 30000})
            await page.click(submitButtonSelector)

            const candidates = await this.waitForFormats(page, async () => {
                // Results sometimes don't show up on the first click
                try {
                    await page!.click(submitButtonSelector)
                } catch (e) {
                    // Button may be gone since results are displayed
                }
            })

            const best = pickBestMp4(candidates)

            if (! best) {
                throw Error('No mp4 format found. Formats seen: ' + JSON.stringify(candidates))
            }

            // Rows that are direct links (usually 360p) need no processing
            if (best.href) {
                return best.href
            }

            try {
                await this.clickCandidate(page, best)

                return await this.waitForDownloadUrl(page)
            } catch (processingError: any) {
                const direct = pickBestDirect(candidates)

                if (direct && direct.href) {
                    return direct.href
                }

                throw processingError
            }
        } catch (error: any) {
            await this.dumpDebug(page)
            throw error
        } finally {
            await browser.close()
        }
    }

    private attachLogging(page: Page): void {
        page.on('console', message => {
            if (['error', 'warning'].includes(message.type())) {
                this.log.add('console.' + message.type(), message.text())
            }
        })
        page.on('pageerror', (error: any) => this.log.add('pageerror', String(error && error.message ? error.message : error)))
        page.on('requestfailed', request => {
            const failure = request.failure()
            this.log.add('request.failed', request.url() + ' ' + (failure ? failure.errorText : ''))
        })
        page.on('response', response => {
            const url = response.url()

            if (response.status() >= 400 || /turnstile|challenges\.cloudflare/i.test(url)) {
                this.log.add('response.' + response.status(), url)
            }
        })
    }

    /** Tells which IP the target site sees (proves whether the proxy is really used) */
    private async logExitIp(page: Page): Promise<void> {
        try {
            const ip = await page.evaluate(async () => {
                const response = await fetch('https://api.ipify.org')

                return await response.text()
            })
            this.log.add('exit-ip', ip)
        } catch (e: any) {
            this.log.add('exit-ip', 'unknown (' + (e && e.message ? e.message : e) + ')')
        }
    }

    private async collectCandidates(page: Page): Promise<FormatCandidate[]> {
        return await page.evaluate((selector: string): FormatCandidate[] => {
            const nodes = Array.from(document.querySelectorAll(selector))

            return nodes.map((node, index) => {
                const row = node.closest('tr, li, .row, .list-group-item') || node.parentElement
                const text = ((node.textContent || '') + ' ' + (row ? row.textContent || '' : '')).replace(/\s+/g, ' ').trim()

                const href = node.tagName === 'A' ? (node as HTMLAnchorElement).href : ''

                return {
                    index,
                    quality: node.getAttribute('data-fquality'),
                    type: node.getAttribute('data-ftype'),
                    text,
                    href: href && /^https?:/.test(href) ? href : null
                }
            })
        }, FORMAT_BUTTONS_SELECTOR)
    }

    private async waitForFormats(page: Page, retrySubmit: () => Promise<void>): Promise<FormatCandidate[]> {
        const start = Date.now()
        let lastRetry = start

        while (Date.now() - start < this.formatsTimeout) {
            await page.evaluate(() => window.scrollBy(0, 500))

            const candidates = await this.collectCandidates(page)

            if (candidates.length > 0) {
                return candidates
            }

            await this.tryPassCloudflareCheck(page)

            if (Date.now() - lastRetry > 12000) {
                lastRetry = Date.now()
                await retrySubmit()
            }

            await sleep(1000)
        }

        const challenge = await page.evaluate(() => !! document.querySelector('#captchaContainer iframe, .cf-turnstile'))

        throw Error(
            'Timeout while waiting for the format buttons (' + FORMAT_BUTTONS_SELECTOR + '). '
            + 'Cloudflare check still displayed : ' + (challenge ? 'yes' : 'no')
        )
    }

    /**
     * The results list is replaced by a Cloudflare Turnstile check until it is passed.
     * It's usually automatic, but when the checkbox is shown we click it.
     */
    private async tryPassCloudflareCheck(page: Page): Promise<void> {
        const now = Date.now()

        if (now - this.lastCaptchaClick < 5000) {
            return
        }

        try {
            const frame = await page.$('#captchaContainer iframe, .cf-turnstile iframe')

            if (! frame) {
                return
            }

            const box = await frame.boundingBox()

            if (! box || box.width < 50) {
                return
            }

            this.lastCaptchaClick = now
            await page.mouse.click(box.x + 30, box.y + box.height / 2, {delay: 80})
        } catch (e) {
            // The widget may be re-rendering
        }
    }

    private async clickCandidate(page: Page, candidate: FormatCandidate): Promise<void> {
        await page.evaluate((selector: string, index: number, attribute: string) => {
            const node = document.querySelectorAll(selector)[index]

            if (! node) {
                throw Error('Format button disappeared')
            }

            node.setAttribute(attribute, '1')
            node.scrollIntoView({block: 'center'})
        }, FORMAT_BUTTONS_SELECTOR, candidate.index, PICK_ATTRIBUTE)

        let tries = 3
        let lastError: Error | null = null

        while (tries > 0) {
            try {
                await page.click('[' + PICK_ATTRIBUTE + ']')

                return
            } catch (e: any) {
                tries--
                lastError = e
                await sleep(3000)
            }
        }

        throw lastError ?? Error('Error while clicking')
    }

    private async waitForDownloadUrl(page: Page): Promise<string> {
        const start = Date.now()

        while (Date.now() - start < this.downloadLinkTimeout) {
            const url = await page.evaluate((selectors: string[]): string | null => {
                for (const selector of selectors) {
                    const element = document.querySelector(selector) as HTMLAnchorElement | null
                    const href = element ? element.href : ''

                    if (href && /^https?:/.test(href) && href !== location.href && ! href.endsWith('#')) {
                        return href
                    }
                }

                return null
            }, DOWNLOAD_LINK_SELECTORS)

            if (url) {
                return url
            }

            await sleep(1000)
        }

        throw Error('No Download URL found')
    }

    private async dumpDebug(page: Page | null): Promise<void> {
        if (! this.debugDir || ! page) {
            return
        }

        console.error('--- yt1d debug log ---\n' + this.log.toString() + '\n--- end ---')

        try {
            await fs.mkdir(this.debugDir, {recursive: true})
            await fs.writeFile(path.join(this.debugDir, 'page.html'), await page.content())
            await fs.writeFile(path.join(this.debugDir, 'network.log'), this.log.toString() + '\n')
            await page.screenshot({path: path.join(this.debugDir, 'page.png'), fullPage: true})
        } catch (e) {
            // Debug is best effort
        }
    }
}
