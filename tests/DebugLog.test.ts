import test from 'node:test'
import assert from 'node:assert/strict'
import { DebugLog, redactProxy } from '../src/DebugLog'

test('DebugLog renders one line per entry with its kind', () => {
    const log = new DebugLog()
    log.add('console.error', 'Boom')
    log.add('request.failed', 'https://x/y net::ERR_BLOCKED')

    assert.deepEqual(log.toString().split('\n'), [
        '[console.error] Boom',
        '[request.failed] https://x/y net::ERR_BLOCKED',
    ])
})

test('DebugLog truncates very long entries', () => {
    const log = new DebugLog(10, 20)
    log.add('x', 'a'.repeat(100))

    assert.equal(log.toString(), '[x] ' + 'a'.repeat(20) + '…')
})

test('DebugLog keeps only the most recent entries', () => {
    const log = new DebugLog(3)
    for (let i = 1; i <= 5; i++) {
        log.add('n', String(i))
    }

    assert.deepEqual(log.toString().split('\n'), ['[n] 3', '[n] 4', '[n] 5'])
})

test('DebugLog is empty by default', () => {
    assert.equal(new DebugLog().toString(), '')
})

test('redactProxy hides credentials but keeps the host', () => {
    assert.equal(redactProxy('http://bob:secret@proxy.example:3128'), 'http://proxy.example:3128')
    assert.equal(redactProxy('proxy.example:3128'), 'http://proxy.example:3128')
})

test('redactProxy reports when no proxy is set', () => {
    assert.equal(redactProxy(null), 'none')
    assert.equal(redactProxy(''), 'none')
})
