import puppeteer, { Browser, BrowserConnectOptions, BrowserLaunchArgumentOptions, LaunchOptions, Page, Product } from 'puppeteer'
import { promises as fs } from 'fs'
import path from 'path'
import { FormatCandidate, pickBestMp4 } from './FormatPicker'

type PuppeteerOptions = LaunchOptions & BrowserLaunchArgumentOptions & BrowserConnectOptions & {
    product?: Product;
    extraPrefsFirefox?: Record<string, unknown>;
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

const PICK_ATTRIBUTE = 'data-yt1d-pick'
const FORMAT_BUTTONS_SELECTOR = 'button[data-fquality], a[data-fquality], [data-ftype][data-fquality]'
const DOWNLOAD_LINK_SELECTORS = ['#A_downloadUrl', 'a#download-link', 'a.btn-download[href^="http"]']

export default class Yt1dAPI {

    public puppeteerOptions: PuppeteerOptions = {
        args: ['--no-sandbox', '--disable-blink-features=AutomationControlled']
    }

    /** Where the page HTML + screenshot are dumped when something fails (env YT1D_DEBUG_DIR by default) */
    public debugDir: string | null = process.env.YT1D_DEBUG_DIR || null

    public formatsTimeout = 45000
    public downloadLinkTimeout = 60000

    async getDownloadLink(videoLink: string): Promise<string>
    {
        const browser = await puppeteer.launch(this.puppeteerOptions)
        let page: Page | null = null

        try {
            const pages = await browser.pages()
            page = pages.length > 0 ? pages[0] : await browser.newPage()
            const mainPage = page

            await page.setUserAgent(
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
            )
            await page.setViewport({width: 1366, height: 900})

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

            await page.goto('https://yt1d.com', {waitUntil: 'domcontentloaded', timeout: 60000})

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

            await this.clickCandidate(page, best)

            return await this.waitForDownloadUrl(page)
        } catch (error: any) {
            await this.dumpDebug(page)
            throw error
        } finally {
            await browser.close()
        }
    }

    private async collectCandidates(page: Page): Promise<FormatCandidate[]> {
        return await page.evaluate((selector: string): FormatCandidate[] => {
            const nodes = Array.from(document.querySelectorAll(selector))

            return nodes.map((node, index) => {
                const row = node.closest('tr, li, .row, .list-group-item') || node.parentElement
                const text = ((node.textContent || '') + ' ' + (row ? row.textContent || '' : '')).replace(/\s+/g, ' ').trim()

                return {
                    index,
                    quality: node.getAttribute('data-fquality'),
                    type: node.getAttribute('data-ftype'),
                    text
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

            if (Date.now() - lastRetry > 12000) {
                lastRetry = Date.now()
                await retrySubmit()
            }

            await sleep(1000)
        }

        throw Error('Timeout while waiting for the format buttons (' + FORMAT_BUTTONS_SELECTOR + ')')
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

                // Last resort : any link pointing to a video file / googlevideo
                const anchors = Array.from(document.querySelectorAll('a[href^="http"]')) as HTMLAnchorElement[]
                const direct = anchors.find(anchor => /googlevideo\.com|\.mp4(\?|$)/i.test(anchor.href))

                return direct ? direct.href : null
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

        try {
            await fs.mkdir(this.debugDir, {recursive: true})
            await fs.writeFile(path.join(this.debugDir, 'page.html'), await page.content())
            await page.screenshot({path: path.join(this.debugDir, 'page.png'), fullPage: true})
        } catch (e) {
            // Debug is best effort
        }
    }
}
