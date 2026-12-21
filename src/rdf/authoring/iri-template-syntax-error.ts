/**
 * Thrown when the text of an IRI template or of a path in one cannot be parsed. It tells where in
 * the text of the template the problem is.
 */
export class IriTemplateSyntaxError extends Error {
    /**
     * Where the text that cannot be parsed starts in the template, counted in UTF-16 code units
     * from 0; `undefined` when the error is not about a part of the template.
     */
    readonly start?: number;

    /**
     * Where the text that cannot be parsed ends in the template, after its last code unit.
     */
    readonly end?: number;

    /**
     * Create the error.
     * @param message What is wrong, in a sentence that can be shown to the author of the template.
     * @param start Where the text that cannot be parsed starts in the template.
     * @param end Where it ends, after its last code unit.
     */
    constructor(message: string, start?: number, end?: number) {
        super(message);

        this.name = 'IriTemplateSyntaxError';
        this.start = start;
        this.end = end;
    }
}
