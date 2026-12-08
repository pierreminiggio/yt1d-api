export interface ProxyConfig {
    /** Value for Chromium's --proxy-server (no credentials) */
    server: string
    username: string | null
    password: string | null
}

export function parseProxy(raw: string | undefined | null): ProxyConfig | null {
    const value = (raw || '').trim()

    if (value === '') {
        return null
    }

    const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : 'http://' + value

    let url: URL

    try {
        url = new URL(withScheme)
    } catch (e) {
        throw Error('Invalid proxy address')
    }

    if (! url.hostname) {
        throw Error('Invalid proxy address (no host)')
    }

    return {
        server: url.protocol + '//' + url.host,
        username: url.username ? decodeURIComponent(url.username) : null,
        password: url.password ? decodeURIComponent(url.password) : null
    }
}
