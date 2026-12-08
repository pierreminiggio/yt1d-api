export interface FormatCandidate {
    /** Position of the candidate among the page's format buttons */
    index: number
    /** Raw value of the data-fquality attribute, if any */
    quality: string | null
    /** Raw value of the data-ftype attribute, if any */
    type: string | null
    /** Visible text of the button and of its table row / list item */
    text: string
    /** Direct file link when the row is an <a> (no processing needed), otherwise null */
    href: string | null
}

export function parseResolution(raw: string | null | undefined): number | null {
    if (! raw) {
        return null
    }

    const match = raw.match(/(\d{3,4})\s*p/i)

    return match ? parseInt(match[1], 10) : null
}

function isMp4(candidate: FormatCandidate): boolean {
    return candidate.type === null || candidate.type.toLowerCase() === 'mp4'
}

function rank(candidate: FormatCandidate): number | null {
    const fromText = parseResolution(candidate.text)

    if (fromText !== null) {
        return fromText
    }

    if (candidate.quality && /^\d+$/.test(candidate.quality)) {
        return parseInt(candidate.quality, 10)
    }

    return null
}

/**
 * Picks the best mp4 button. The site changes its markup regularly, so the
 * resolution is read from the label first, then from data-fquality.
 */
export function pickBestMp4(candidates: FormatCandidate[]): FormatCandidate | null {
    const mp4s = candidates.filter(isMp4)

    return bestOf(mp4s)
}

/** Best mp4 that already exposes a direct link (used when the processing of the best one fails) */
export function pickBestDirect(candidates: FormatCandidate[]): FormatCandidate | null {
    return bestOf(candidates.filter(candidate => isMp4(candidate) && candidate.href))
}

function bestOf(mp4s: FormatCandidate[]): FormatCandidate | null {
    if (mp4s.length === 0) {
        return null
    }

    let best: FormatCandidate | null = null
    let bestRank = -1

    for (const candidate of mp4s) {
        const candidateRank = rank(candidate)

        if (candidateRank !== null && candidateRank > bestRank) {
            best = candidate
            bestRank = candidateRank
        }
    }

    return best ?? mp4s[0]
}
