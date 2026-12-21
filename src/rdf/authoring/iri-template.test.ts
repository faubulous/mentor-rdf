import { RdfDataFactory } from "../rdf-data-factory";
import { IriTemplate } from "./iri-template";
import { IriTemplateContext } from "./iri-template-context";
import { IriTemplateKind } from "./iri-template-kind";
import { IriTemplateSyntaxError } from "./iri-template-syntax-error";
import { DOCUMENT_PREFIXES, parseTurtle, PLANT_NAMESPACE, PREFIXES } from "./tests/helpers";

const { namedNode } = RdfDataFactory;

const DOCUMENT = parseTurtle(`${DOCUMENT_PREFIXES}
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
 * Get the context a template is evaluated in for a resource of the test document.
 * @param localName The local name of the resource in the test namespace.
 * @param language The default language.
 * @returns The context.
 */
function getContext(localName: string, language = 'en'): IriTemplateContext {
    return { subject: namedNode(PLANT_NAMESPACE + localName), graph: DOCUMENT.graph, language, prefixes: DOCUMENT.prefixes, base: DOCUMENT.base };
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
            expect(template.readsThis).toBe(false);
        });

        it('reads the resource itself in a value template', () => {
            const template = parse('BFO:{$this|digits}', 'value');

            expect(template.parts[1]).toEqual({ kind: 'this', transforms: ['digits'] });
            expect(template.readsThis).toBe(true);
        });

        it('tells the predicates it reads on the resource itself', () => {
            expect(parse('{rdfs:label}-{^sh:property/sh:path}-{skos:inScheme/rdfs:label}-{rdfs:label@de}').getSubjectPredicates()).toEqual([PREFIXES.rdfs + 'label', PREFIXES.skos + 'inScheme']);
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
                ['{prefix:}x', 'value', 'only allowed in a namespace'],
                ['{$this}', 'localPart', 'only allowed in the template of a value'],
                ['{$this}/', 'namespace', 'only allowed in the template of a value'],
                ['{$this|title}', 'value', 'not a transform'],
                ['{$this|digits|iri}', 'value', 'must come first'],
                ['{}', 'localPart', 'empty'],
                ['', 'localPart', 'empty']
            ];

            for (const [source, kind, message] of cases) {
                expect(() => parse(source, kind), source).toThrow(IriTemplateSyntaxError);
                expect(() => parse(source, kind), source).toThrow(message);
            }
        });

        it('gives the namespace of a prefix declared where the template is written', () => {
            const template = parse('{rdfs:}{$this}', 'value');

            expect(template.parts[0]).toEqual({ kind: 'text', text: PREFIXES.rdfs });
            expect(() => parse('{docs:}{$this}', 'value')).toThrow("The prefix 'docs:' is not declared.");
            expect(() => parse('{rdfs:|pascal}', 'value')).toThrow('takes no options');
        });

        it('tells the prefixes it uses where it is written', () => {
            expect(IriTemplate.getPrefixes('{docs:}{$this}-{rdfs:label@en|pascal}-{^sh:property/skos:notation}-{prefix:ex}{counter}-{docs:}')).toEqual(['docs', 'rdfs', 'sh', 'skos']);
            expect(IriTemplate.getPrefixes('{rdfs:label')).toEqual([]);
        });

        it('takes a single word for a misspelled slot name, not for a path', () => {
            expect(() => parse('Q-{couter|4}')).toThrow("'couter' is not a slot: did you mean {counter}?");
            expect(() => parse('{label}')).toThrow("'label' is neither a slot nor a path");
            expect(parse('{a}').parts[0]).toMatchObject({ kind: 'path', readsType: true });
        });

        it('tells where in the template the text that cannot be parsed is', () => {
            const cases: [string, IriTemplateKind, string][] = [
                ['{rdfx:label|pascal}', 'localPart', 'rdfx:'],
                ['{ rdfs:label | rascal }', 'localPart', 'rascal'],
                ['{rdfs:label|pascal|iri}', 'localPart', 'iri'],
                ['Q-{couter|4}', 'localPart', 'couter'],
                ['{counter|4|5}', 'localPart', '5'],
                ['{counter|x}', 'localPart', 'x'],
                ['{uuid|pascal|ascii}', 'localPart', 'pascal|ascii'],
                ['{counter}-{counter}', 'localPart', '{counter}'],
                ['x-{base}-y', 'localPart', '{base}'],
                ['C-{rdfs:label', 'localPart', '{rdfs:label'],
                ['C}', 'localPart', '}'],
                ['C-{}', 'localPart', '{}'],
                ['', 'localPart', '']
            ];

            for (const [source, kind, marked] of cases) {
                let error: IriTemplateSyntaxError | undefined;

                try {
                    parse(source, kind);
                } catch (thrown) {
                    error = thrown as IriTemplateSyntaxError;
                }

                expect(error && source.slice(error.start, error.end), source).toBe(marked);
            }
        });
    });

    describe("evaluate", () => {
        it('reads a label in the language and transforms it', () => {
            expect(parse('{rdfs:label|pascal}').evaluate(getContext('Pump'))).toEqual({ kind: 'text', text: 'PumpStation' });
            expect(parse('{rdfs:label|pascal}').evaluate(getContext('Pump', 'de'))).toEqual({ kind: 'text', text: 'Pumpstation' });
            expect(parse('{rdfs:label@de}').evaluate(getContext('Pump'))).toEqual({ kind: 'text', text: 'Pumpstation' });
        });

        it('falls back to literals without a language', () => {
            expect(parse('{rdfs:label|pascal}').evaluate(getContext('Valve'))).toEqual({ kind: 'text', text: 'Valve' });
        });

        it('reads only literals in the language a slot names', () => {
            expect(parse('{rdfs:label@fr}').evaluate(getContext('Valve'))).toEqual({ kind: 'pending', slot: 'rdfs:label@fr' });
            expect(parse('{rdfs:label}').evaluate(getContext('Valve', 'fr'))).toEqual({ kind: 'text', text: 'valve' });
        });

        it('is pending without a value and ambiguous with several values', () => {
            expect(parse('{rdfs:label}').evaluate(getContext('Unnamed'))).toEqual({ kind: 'pending', slot: 'rdfs:label' });
            expect(parse('{rdfs:label}').evaluate(getContext('Twice'))).toEqual({ kind: 'ambiguous', slot: 'rdfs:label', values: ['first', 'second'] });
        });

        it('is ambiguous with several values even when their texts are equal after the transforms', () => {
            expect(parse('{rdfs:label|pascal}').evaluate(getContext('Same'))).toEqual({ kind: 'ambiguous', slot: 'rdfs:label', values: ['same', 'Same'] });
        });

        it('reads the local name, IRI or namespace of the resource itself', () => {
            const context = { ...getContext('C000041'), subject: namedNode('http://purl.obolibrary.org/obo/BFO_0000025') };

            expect(parse('BFO:{$this|digits}', 'value').evaluate(context)).toEqual({ kind: 'text', text: 'BFO:0000025' });
            expect(parse('{$this}', 'value').evaluate(context)).toEqual({ kind: 'text', text: 'BFO_0000025' });
            expect(parse('{$this|iri}', 'value').evaluate(context)).toEqual({ kind: 'text', text: 'http://purl.obolibrary.org/obo/BFO_0000025' });
            expect(parse('{$this|namespace}', 'value').evaluate(context)).toEqual({ kind: 'text', text: 'http://purl.obolibrary.org/obo/' });
            expect(parse('{$this|digits}', 'value').evaluate(getContext('Pump'))).toEqual({ kind: 'pending', slot: '$this' });
        });

        it('fills namespace slots from the document', () => {
            expect(parse('{prefix:}x/', 'namespace').evaluate(getContext('Pump'))).toEqual({ kind: 'text', text: `${PLANT_NAMESPACE}x/` });
            expect(parse('{base}', 'namespace').evaluate(getContext('Pump'))).toEqual({ kind: 'text', text: 'https://example.org/base/' });
            expect(parse('{prefix:ex}', 'namespace').evaluate(getContext('Pump'))).toEqual({ kind: 'undeclared-prefix', prefix: 'ex' });
            expect(parse('{skos:inScheme|iri}/', 'namespace').evaluate(getContext('C000041'))).toEqual({ kind: 'text', text: 'https://example.org/schemes/plant/' });
        });
    });

    describe("generate", () => {
        it('numbers a counter after the highest number of the IRIs it matches', () => {
            const existing = [`${PLANT_NAMESPACE}C000041`, `${PLANT_NAMESPACE}C000007`, `${PLANT_NAMESPACE}Other12`];
            const result = parse('C{counter|6}').generate(getContext('New'), PLANT_NAMESPACE, pattern => IriTemplate.getNextNumber(existing, pattern));

            expect(result).toEqual({ kind: 'text', text: 'C000042' });
        });

        it('starts a counter at 1', () => {
            expect(parse('C{counter|3}').generate(getContext('New'), 'https://example.org/other#', pattern => IriTemplate.getNextNumber([], pattern))).toEqual({ kind: 'text', text: 'C001' });
        });

        it('makes UUIDs and ULIDs that the pattern of the template matches', () => {
            for (const source of ['id-{uuid}', 'id-{ulid}']) {
                const template = parse(source);
                const generated = template.generate(getContext('Pump'), '', () => 1);
                const pattern = template.match(getContext('Pump'));

                expect(generated.kind).toBe('text');
                expect(pattern.kind).toBe('pattern');
                expect(pattern.kind === 'pattern' && generated.kind === 'text' && pattern.pattern.test(generated.text)).toBe(true);
            }
        });
    });

    describe("match", () => {
        it('matches the text with any number for a counter', () => {
            const result = parse('{rdfs:label|pascal}-{counter|2}').match(getContext('Pump'));

            expect(result.kind).toBe('pattern');

            if (result.kind === 'pattern') {
                expect(result.pattern.test('PumpStation-07')).toBe(true);
                expect(result.pattern.test('PumpStation-123')).toBe(true);
                expect(result.pattern.test('PumpStation-7')).toBe(false);
                expect(result.pattern.test('PumpStationX-07')).toBe(false);
            }
        });

        it('escapes the text of slots', () => {
            const result = parse('{rdfs:label}').match(getContext('Pump'));

            expect(result.kind === 'pattern' && result.pattern.test('pump station')).toBe(true);
            expect(result.kind === 'pattern' && result.pattern.test('pump.station')).toBe(false);
        });
    });

    describe("test", () => {
        it('compares a template whose slots give text as text', () => {
            const template = parse('{rdfs:label|pascal}');

            expect(template.test(getContext('Pump'), 'PumpStation')).toEqual({ kind: 'match' });
            expect(template.test(getContext('Pump'), 'Pump')).toEqual({ kind: 'mismatch' });
        });

        it('matches a template with a counter by its pattern', () => {
            const template = parse('{rdfs:label|pascal}-{counter|2}');

            expect(template.test(getContext('Pump'), 'PumpStation-07')).toEqual({ kind: 'match' });
            expect(template.test(getContext('Pump'), 'PumpStation-7')).toEqual({ kind: 'mismatch' });
        });

        it('tells why a template gives no text', () => {
            expect(parse('{rdfs:label}').test(getContext('Unnamed'), 'x')).toEqual({ kind: 'pending', slot: 'rdfs:label' });
        });

        it('tells why a template gives no text even when the text differs before the slot', () => {
            expect(parse('A{rdfs:label}').test(getContext('Unnamed'), 'B')).toEqual({ kind: 'pending', slot: 'rdfs:label' });
            expect(parse('A{rdfs:label}').test(getContext('Twice'), 'B')).toMatchObject({ kind: 'ambiguous' });
        });

        it('tests the text from a start position', () => {
            const iri = `${PLANT_NAMESPACE}PumpStation`;
            const start = PLANT_NAMESPACE.length;

            expect(parse('{rdfs:label|pascal}').test(getContext('Pump'), iri, start)).toEqual({ kind: 'match' });
            expect(parse('{rdfs:label|pascal}-{counter|2}').test(getContext('Pump'), `${iri}-07`, start)).toEqual({ kind: 'match' });
            expect(parse('Pump').test(getContext('Pump'), iri, start)).toEqual({ kind: 'mismatch' });
            expect(parse('Station').test(getContext('Pump'), iri, start)).toEqual({ kind: 'mismatch' });
        });
    });
});
