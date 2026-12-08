"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.redactProxy = exports.DebugLog = void 0;
const ProxyConfig_1 = require("./ProxyConfig");
class DebugLog {
    constructor(maxEntries = 500, maxLength = 400) {
        this.maxEntries = maxEntries;
        this.maxLength = maxLength;
        this.entries = [];
    }
    add(kind, text) {
        const shown = text.length > this.maxLength ? text.slice(0, this.maxLength) + '…' : text;
        this.entries.push('[' + kind + '] ' + shown);
        if (this.entries.length > this.maxEntries) {
            this.entries.shift();
        }
    }
    toString() {
        return this.entries.join('\n');
    }
}
exports.DebugLog = DebugLog;
/** Proxy address safe to print in logs (no credentials) */
function redactProxy(raw) {
    const proxy = (0, ProxyConfig_1.parseProxy)(raw);
    return proxy ? proxy.server : 'none';
}
exports.redactProxy = redactProxy;
