import { parseProxy } from './ProxyConfig'

export class DebugLog {
    private entries: string[] = []

    constructor(private maxEntries = 500, private maxLength = 400) {
    }

    add(kind: string, text: string): void {
        const shown = text.length > this.maxLength ? text.slice(0, this.maxLength) + '…' : text

        this.entries.push('[' + kind + '] ' + shown)

        if (this.entries.length > this.maxEntries) {
            this.entries.shift()
        }
    }

    toString(): string {
        return this.entries.join('\n')
    }
}

/** Proxy address safe to print in logs (no credentials) */
export function redactProxy(raw: string | null | undefined): string {
    const proxy = parseProxy(raw)

    return proxy ? proxy.server : 'none'
}
