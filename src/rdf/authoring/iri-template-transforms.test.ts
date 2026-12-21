import { RdfDataFactory } from "../rdf-data-factory";
import { IriTemplateTransforms } from "./iri-template-transforms";

const { literal, namedNode } = RdfDataFactory;

/**
 * Apply transforms to a literal.
 * @param text The lexical form of the literal.
 * @param transforms The names of the transforms.
 * @returns The transformed text, or `undefined` when a transform gives none.
 */
function transform(text: string, ...transforms: string[]): string | undefined {
    return IriTemplateTransforms.apply(literal(text), transforms);
}

describe("IriTemplateTransforms", () => {
    it('joins words in PascalCase and camelCase, keeping the rest of each word as it is written', () => {
        expect(transform('pump station', 'pascal')).toBe('PumpStation');
        expect(transform('pump station', 'camel')).toBe('pumpStation');
        expect(transform('URI scheme', 'pascal')).toBe('URIScheme');
        expect(transform('has part-of (direct)', 'camel')).toBe('hasPartOfDirect');
    });

    it('joins lower case words with underscores and hyphens', () => {
        expect(transform('Pump Station 2', 'snake')).toBe('pump_station_2');
        expect(transform('Pump Station 2', 'kebab')).toBe('pump-station-2');
    });

    it('changes the case of the whole text', () => {
        expect(transform('Pump', 'lower')).toBe('pump');
        expect(transform('Pump', 'upper')).toBe('PUMP');
    });

    it('spells letters in ASCII and drops what has no spelling', () => {
        expect(transform('Grüße', 'ascii')).toBe('Grusse');
        expect(transform('Æther Øl', 'ascii')).toBe('AEther Ol');
        expect(transform('水 pump', 'ascii')).toBe(' pump');
    });

    it('gives the last run of digits as written, and no text for a value without digits', () => {
        expect(IriTemplateTransforms.apply(namedNode('http://purl.obolibrary.org/obo/BFO_0000025'), ['digits'])).toBe('0000025');
        expect(transform('v2 release 10', 'digits')).toBe('10');
        expect(transform('pump', 'digits')).toBeUndefined();
        expect(transform('pump', 'digits', 'upper')).toBeUndefined();
    });

    it('applies transforms in order', () => {
        expect(transform('größe der pumpe', 'ascii', 'pascal')).toBe('GrosseDerPumpe');
    });

    it('gives the local part of an IRI, its whole IRI or its namespace', () => {
        const term = namedNode('https://example.org/schemes/plant');

        expect(IriTemplateTransforms.apply(term, [])).toBe('plant');
        expect(IriTemplateTransforms.apply(term, ['iri'])).toBe('https://example.org/schemes/plant');
        expect(IriTemplateTransforms.apply(term, ['namespace'])).toBe('https://example.org/schemes/');
        expect(IriTemplateTransforms.apply(term, ['iri', 'upper'])).toBe('HTTPS://EXAMPLE.ORG/SCHEMES/PLANT');
    });

    it('knows its transforms and which of them choose the text of a value', () => {
        expect(IriTemplateTransforms.isKnown('pascal')).toBe(true);
        expect(IriTemplateTransforms.isKnown('title')).toBe(false);
        expect(IriTemplateTransforms.isValueTransform('iri')).toBe(true);
        expect(IriTemplateTransforms.isValueTransform('pascal')).toBe(false);
    });
});
