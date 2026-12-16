/**
 * Thrown when the text of an IRI template or of a path in one cannot be parsed.
 */
export class IriTemplateSyntaxError extends Error {
    /**
     * Create the error.
     * @param message What is wrong, in a sentence that can be shown to the author of the template.
     */
    constructor(message: string) {
        super(message);

        this.name = 'IriTemplateSyntaxError';
    }
}
