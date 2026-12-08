export interface FormatCandidate {
    /** Position of the candidate among the page's format buttons */
    index: number;
    /** Raw value of the data-fquality attribute, if any */
    quality: string | null;
    /** Raw value of the data-ftype attribute, if any */
    type: string | null;
    /** Visible text of the button and of its table row / list item */
    text: string;
}
export declare function parseResolution(raw: string | null | undefined): number | null;
/**
 * Picks the best mp4 button. The site changes its markup regularly, so the
 * resolution is read from the label first, then from data-fquality.
 */
export declare function pickBestMp4(candidates: FormatCandidate[]): FormatCandidate | null;
