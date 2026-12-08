import test from 'node:test'
import assert from 'node:assert/strict'
import { parseResolution, pickBestMp4, pickBestDirect, FormatCandidate } from '../src/FormatPicker'

const c = (over: Partial<FormatCandidate>): FormatCandidate => ({
    index: 0, quality: null, type: 'mp4', text: '', href: null, ...over
})

test('parseResolution reads "1080p" style labels', () => {
    assert.equal(parseResolution('MP4 1080p (.mp4) Download'), 1080)
    assert.equal(parseResolution('720p60'), 720)
    assert.equal(parseResolution('2160P'), 2160)
})

test('parseResolution returns null when no resolution is found', () => {
    assert.equal(parseResolution('Download'), null)
    assert.equal(parseResolution(''), null)
    assert.equal(parseResolution(null), null)
})

test('pickBestMp4 ignores non-mp4 candidates', () => {
    const best = pickBestMp4([
        c({ index: 0, type: 'mp3', text: '320kbps' }),
        c({ index: 1, type: 'mp4', text: '360p' }),
    ])
    assert.equal(best?.index, 1)
})

test('pickBestMp4 picks the highest resolution from the label', () => {
    const best = pickBestMp4([
        c({ index: 0, text: '360p' }),
        c({ index: 1, text: '1080p' }),
        c({ index: 2, text: '720p' }),
    ])
    assert.equal(best?.index, 1)
})

test('pickBestMp4 falls back to the data-fquality attribute when the label has no resolution', () => {
    const best = pickBestMp4([
        c({ index: 0, quality: '360', text: 'Download' }),
        c({ index: 1, quality: '720', text: 'Download' }),
    ])
    assert.equal(best?.index, 1)
})

test('pickBestMp4 treats a missing type as mp4 when no type info is exposed', () => {
    const best = pickBestMp4([c({ index: 3, type: null, text: '480p' })])
    assert.equal(best?.index, 3)
})

test('pickBestMp4 returns the first mp4 when nothing is rankable', () => {
    const best = pickBestMp4([
        c({ index: 5, text: 'Download' }),
        c({ index: 6, text: 'Download' }),
    ])
    assert.equal(best?.index, 5)
})

test('pickBestMp4 returns null when there is no candidate', () => {
    assert.equal(pickBestMp4([]), null)
    assert.equal(pickBestMp4([c({ type: 'mp3', text: '128kbps' })]), null)
})

// Rows copied from the real yt1d.lol results page (data-fquality is "128" on every row)
const realRows: FormatCandidate[] = [
    c({ index: 0, quality: '128', type: 'm4a', text: 'Download 128k (.m4a) 3.71MB Download' }),
    c({ index: 1, quality: '128', type: 'mp3', text: 'Download 128k (.mp3) 3.74MB Download' }),
    c({ index: 2, quality: '128', type: 'mp3', text: 'Download 320k (.mp3) 9.35MB Download' }),
    c({ index: 3, quality: '128', type: 'mp4', text: 'Download 720p60 mp4 | avc1 57.02MB Download' }),
    c({ index: 4, quality: '128', type: 'mp4', text: 'Download 720p mp4 | avc1 41.84MB Download' }),
    c({ index: 5, quality: '128', type: 'mp4', text: 'Download 360p mp4 | avc1 12.3MB Download', href: 'https://rr2.googlevideo.com/videoplayback?itag=18' }),
]

test('pickBestMp4 works on the real page rows (720p60 beats 360p, audio ignored)', () => {
    assert.equal(pickBestMp4(realRows)?.index, 3)
})

test('pickBestDirect returns the best mp4 that already has a direct link', () => {
    assert.equal(pickBestDirect(realRows)?.index, 5)
})

test('pickBestDirect returns null when no candidate has a direct link', () => {
    assert.equal(pickBestDirect(realRows.slice(0, 5)), null)
})

test('pickBestDirect ignores non-mp4 candidates with a link', () => {
    assert.equal(pickBestDirect([c({ type: 'mp3', text: '128k', href: 'https://x' })]), null)
})
