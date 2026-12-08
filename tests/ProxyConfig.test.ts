import test from 'node:test'
import assert from 'node:assert/strict'
import { parseProxy } from '../src/ProxyConfig'

test('parseProxy returns null when nothing is configured', () => {
    assert.equal(parseProxy(undefined), null)
    assert.equal(parseProxy(''), null)
    assert.equal(parseProxy('   '), null)
})

test('parseProxy reads a plain http proxy', () => {
    assert.deepEqual(parseProxy('http://mydomainname.com:8080'), {
        server: 'http://mydomainname.com:8080', username: null, password: null
    })
})

test('parseProxy extracts credentials, which Chromium does not accept in --proxy-server', () => {
    assert.deepEqual(parseProxy('http://bob:p%40ss@mydomainname.com:3128'), {
        server: 'http://mydomainname.com:3128', username: 'bob', password: 'p@ss'
    })
})

test('parseProxy supports https and socks5 schemes', () => {
    assert.equal(parseProxy('https://p.example:8443')?.server, 'https://p.example:8443')
    assert.equal(parseProxy('socks5://p.example:1080')?.server, 'socks5://p.example:1080')
})

test('parseProxy adds the http scheme when it is missing', () => {
    assert.equal(parseProxy('mydomainname.com:8080')?.server, 'http://mydomainname.com:8080')
})

test('parseProxy rejects a value that is not a proxy address', () => {
    assert.throws(() => parseProxy('http://'), /proxy/i)
})
