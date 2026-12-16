import { RdfDataFactory } from "../rdf/rdf-data-factory";
import { IriTemplate, IriTemplateContext, IriTemplateKind } from "./iri-template";
import { IriTemplateSyntaxError } from "./iri-template-syntax-error";
import { parseTurtle } from "./tests/helpers";

const { namedNode } = RdfDataFactory;

const PREFIXES = { rdfs: 'http://www.w3.org/2000/01/rdf-schema#', skos: 'http://www.w3.org/2004/02/skos/core#', sh: 'http://www.w3.org/ns/shacl#' };

const DOCUMENT = parseTurtle(`
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX skos: <http://www.w3.org/2004/02/skos/core#>
PREFIX : <https://example.org/plant#>
BASE <https://example.org/base/>

:Pump rdfs:label "pump station"@en , "Pumpstation"@de .
:Valve rdfs:label "valve" .
:Twice rdfs:label "first"@en , "second"@en .
:Same rdfs:label "same"@en , "Same"@en .
:Unnamed rdfs:comment "no label" .
:C000041 skos:inScheme <https://example.org/schemes/plant> .
:C000007 skos:inScheme <https://example.org/schemes/plant> .
`);

/**
 * The context a template is evaluated in for a resource of the test document.
 * @param localName The local name of the resource in `https://example.org/plant#`.
 * @param language The default language.
 * @returns The context.
 */
function contextOf(localName: string, language = 'en'): IriTemplateContext {
    return { subject: namedNode(`https://example.org/plant#${localName}`), graph: DOCUMENT.graph, language, prefixes: DOCUMENT.prefixes, base: DOCUMENT.base };
}

/**
 * Parse a template with the test prefixes.
 * @param source The text of the template.
 * @param kind What the template makes.
 * @returns The template.
 */
function parse(source: string, kind: IriTemplateKind = 'localPart'): IriTemplate {
    return IriTemplate.parse(source, kind, PREFIXES);
}

describe("IriTemplate", () => {
    describe("parse", () => {
        it('splits text and slots', () => {
            const template = parse('C-{rdfs:label@de|pascal|ascii}-{counter|4}');

            expect(template.parts.map(part => part.kind)).toEqual(['text', 'path', 'text', 'counter']);
            expect(template.parts[1]).toMatchObject({ source: 'rdfs:label@de', language: 'de', transforms: ['pascal', 'ascii'] });
            expect(template.parts[3]).toEqual({ kind: 'counter', width: 4 });
            expect(template.isGenerative).toBe(true);
        });

        it('refuses malformed templates', () => {
            const cases: [string, IriTemplateKind, string][] = [
                ['{rdfs:label', 'localPart', 'not closed'],
                ['label}', 'localPart', 'closes no slot'],
                ['{rdfs:{label}}', 'localPart', 'not closed'],
                ['{rdfs:label|title}', 'localPart', 'not a transform'],
                ['{rdfs:label|pascal|iri}', 'localPart', 'must come first'],
                ['{counter}{counter}', 'localPart', 'at most one counter'],
                ['{counter|x}', 'localPart', 'its width'],
                ['{uuid|pascal}', 'localPart', 'takes no options'],
                ['{prefix:}{counter}', 'namespace', 'takes no {counter}'],
                ['{base}x', 'localPart', 'only allowed in a namespace'],
                ['{}', 'localPart', 'empty'],
                ['', 'localPart', 'empty']
            ];

            for (const [source, kind, message] of cases) {
                expect(() => parse(source, kind), source).toThrow(IriTemplateSyntaxError);
                expect(() => parse(source, kind), source).toThrow(message);
            }
        });
    });

    describe("evaluate", () => {
        it('reads a label in the language and transforms it', () => {
            expect(parse('{rdfs:label|pascal}').evaluate(contextOf('Pump'))).toEqual({ kind: 'text', text: 'PumpStation' });
            expect(parse('{rdfs:label|pascal}').evaluate(contextOf('Pump', 'de'))).toEqual({ kind: 'text', text: 'Pumpstation' });
            expect(parse('{rdfs:label@de}').evaluate(contextOf('Pump'))).toEqual({ kind: 'text', text: 'Pumpstation' });
        });

        it('falls back to literals without a language', () => {
            expect(parse('{rdfs:label|pascal}').evaluate(contextOf('Valve'))).toEqual({ kind: 'text', text: 'Valve' });
        });

        it('is pending without a value and ambiguous with several texts', () => {
            expect(parse('{rdfs:label}').evaluate(contextOf('Unnamed'))).toEqual({ kind: 'pending', slot: 'rdfs:label' });
            expect(parse('{rdfs:label}').evaluate(contextOf('Twice'))).toEqual({ kind: 'ambiguous', slot: 'rdfs:label', values: ['first', 'second'] });
            expect(parse('{rdfs:label|pascal}').evaluate(contextOf('Same'))).toEqual({ kind: 'text', text: 'Same' });
        });

        it('fills namespace slots from the document', () => {
            expect(parse('{prefix:}x/', 'namespace').evaluate(contextOf('Pump'))).toEqual({ kind: 'text', text: 'https://example.org/plant#x/' });
            expect(parse('{base}', 'namespace').evaluate(contextOf('Pump'))).toEqual({ kind: 'text', text: 'https://example.org/base/' });
            expect(parse('{prefix:ex}', 'namespace').evaluate(contextOf('Pump'))).toEqual({ kind: 'pending', slot: 'prefix:ex' });
            expect(parse('{skos:inScheme|iri}/', 'namespace').evaluate(contextOf('C000041'))).toEqual({ kind: 'text', text: 'https://example.org/schemes/plant/' });
        });
    });

    describe("generate", () => {
        it('numbers a counter after the highest number of the IRIs it matches', () => {
            const existing = ['https://example.org/plant#C000041', 'https://example.org/plant#C000007', 'https://example.org/plant#Other12'];
            const result = parse('C{counter|6}').generate(contextOf('New'), 'https://example.org/plant#', pattern => IriTemplate.getNextNumber(existing, pattern));

            expect(result).toEqual({ kind: 'text', text: 'C000042' });
        });

        it('starts a counter at 1', () => {
            expect(parse('C{counter|3}').generate(contextOf('New'), 'https://example.org/other#', pattern => IriTemplate.getNextNumber([], pattern))).toEqual({ kind: 'text', text: 'C001' });
        });

        it('makes UUIDs and ULIDs that the pattern of the template matches', () => {
            for (const source of ['id-{uuid}', 'id-{ulid}']) {
                const template = parse(source);
                const generated = template.generate(contextOf('Pump'), '', () => 1);
                const pattern = template.match(contextOf('Pump'));

                expect(generated.kind).toBe('text');
                expect(pattern.kind).toBe('pattern');
                expect(pattern.kind === 'pattern' && generated.kind === 'text' && pattern.pattern.test(generated.text)).toBe(true);
            }
        });
    });

    describe("match", () => {
        it('matches the text with any number for a counter', () => {
            const result = parse('{rdfs:label|pascal}-{counter|2}').match(contextOf('Pump'));

            expect(result.kind).toBe('pattern');

            if (result.kind === 'pattern') {
                expect(result.pattern.test('PumpStation-07')).toBe(true);
                expect(result.pattern.test('PumpStation-123')).toBe(true);
                expect(result.pattern.test('PumpStation-7')).toBe(false);
                expect(result.pattern.test('PumpStationX-07')).toBe(false);
            }
        });

        it('escapes the text of slots', () => {
            const result = parse('{rdfs:label}').match(contextOf('Pump'));

            expect(result.kind === 'pattern' && result.pattern.test('pump station')).toBe(true);
            expect(result.kind === 'pattern' && result.pattern.test('pump.station')).toBe(false);
        });
    });

    describe("test", () => {
        it('compares a template whose slots give text as text', () => {
            const template = parse('{rdfs:label|pascal}');

            expect(template.test(contextOf('Pump'), 'PumpStation')).toEqual({ kind: 'match' });
            expect(template.test(contextOf('Pump'), 'Pump')).toEqual({ kind: 'mismatch' });
        });

        it('matches a template with a counter by its pattern', () => {
            const template = parse('{rdfs:label|pascal}-{counter|2}');

            expect(template.test(contextOf('Pump'), 'PumpStation-07')).toEqual({ kind: 'match' });
            expect(template.test(contextOf('Pump'), 'PumpStation-7')).toEqual({ kind: 'mismatch' });
        });

        it('tells why a template gives no text', () => {
            expect(parse('{rdfs:label}').test(contextOf('Unnamed'), 'x')).toEqual({ kind: 'pending', slot: 'rdfs:label' });
        });

        it('tells why a template gives no text even when the text differs before the slot', () => {
            expect(parse('A{rdfs:label}').test(contextOf('Unnamed'), 'B')).toEqual({ kind: 'pending', slot: 'rdfs:label' });
            expect(parse('A{rdfs:label}').test(contextOf('Twice'), 'B')).toMatchObject({ kind: 'ambiguous' });
        });

        it('tests the text from a start position', () => {
            const iri = 'https://example.org/plant#PumpStation';
            const start = iri.indexOf('#') + 1;

            expect(parse('{rdfs:label|pascal}').test(contextOf('Pump'), iri, start)).toEqual({ kind: 'match' });
            expect(parse('{rdfs:label|pascal}-{counter|2}').test(contextOf('Pump'), `${iri}-07`, start)).toEqual({ kind: 'match' });
            expect(parse('Pump').test(contextOf('Pump'), iri, start)).toEqual({ kind: 'mismatch' });
            expect(parse('Station').test(contextOf('Pump'), iri, start)).toEqual({ kind: 'mismatch' });
        });
    });
});
