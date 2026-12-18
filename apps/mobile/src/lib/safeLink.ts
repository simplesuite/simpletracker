const ALLOWED_SCHEMES = /^(https?|mailto|tel):/i;

/** Only http, https, mailto and tel links may be opened from rendered markdown. */
export function isSafeLink(url: string): boolean {
    // Strip whitespace/control chars some parsers ignore inside a scheme (e.g. "java\tscript:").
    return ALLOWED_SCHEMES.test(url.replace(/[\u0000-\u0020]/g, ''));
}
