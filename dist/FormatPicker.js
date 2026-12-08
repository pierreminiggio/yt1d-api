"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.pickBestDirect = exports.pickBestMp4 = exports.parseResolution = void 0;
function parseResolution(raw) {
    if (!raw) {
        return null;
    }
    const match = raw.match(/(\d{3,4})\s*p/i);
    return match ? parseInt(match[1], 10) : null;
}
exports.parseResolution = parseResolution;
function isMp4(candidate) {
    return candidate.type === null || candidate.type.toLowerCase() === 'mp4';
}
function rank(candidate) {
    const fromText = parseResolution(candidate.text);
    if (fromText !== null) {
        return fromText;
    }
    if (candidate.quality && /^\d+$/.test(candidate.quality)) {
        return parseInt(candidate.quality, 10);
    }
    return null;
}
/**
 * Picks the best mp4 button. The site changes its markup regularly, so the
 * resolution is read from the label first, then from data-fquality.
 */
function pickBestMp4(candidates) {
    const mp4s = candidates.filter(isMp4);
    return bestOf(mp4s);
}
exports.pickBestMp4 = pickBestMp4;
/** Best mp4 that already exposes a direct link (used when the processing of the best one fails) */
function pickBestDirect(candidates) {
    return bestOf(candidates.filter(candidate => isMp4(candidate) && candidate.href));
}
exports.pickBestDirect = pickBestDirect;
function bestOf(mp4s) {
    if (mp4s.length === 0) {
        return null;
    }
    let best = null;
    let bestRank = -1;
    for (const candidate of mp4s) {
        const candidateRank = rank(candidate);
        if (candidateRank !== null && candidateRank > bestRank) {
            best = candidate;
            bestRank = candidateRank;
        }
    }
    return best !== null && best !== void 0 ? best : mp4s[0];
}
