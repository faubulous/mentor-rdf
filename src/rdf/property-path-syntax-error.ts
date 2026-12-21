/**
 * Thrown when the text of a property path cannot be parsed. It is a `SyntaxError`, and tells
 * where in the text of the path the problem is.
 */
export class PropertyPathSyntaxError extends SyntaxError {
    /**
     * Where the text that cannot be parsed starts in the path, counted in UTF-16 code units from 0.
     */
    readonly start: number;

    /**
     * Where the text that cannot be parsed ends in the path, after its last code unit.
     */
    readonly end: number;

    /**
     * Create the error.
     * @param message What is wrong, in a sentence that can be shown to the author of the path.
     * @param start Where the text that cannot be parsed starts in the path.
     * @param end Where it ends, after its last code unit.
     */
    constructor(message: string, start: number, end: number) {
        super(message);

        this.name = 'PropertyPathSyntaxError';
        this.start = start;
        this.end = end;
    }
}
