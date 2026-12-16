import { SH } from "../../ontologies";
import { RdfDataFactory } from "../rdf-data-factory";
import { IriShapeContext } from "./iri-shape-context";
import { createShape, DOCUMENT_PREFIXES, parseTurtle, PLANT_NAMESPACE } from "./tests/helpers";

const { namedNode } = RdfDataFactory;

const DOCUMENT = parseTurtle(`${DOCUMENT_PREFIXES}
:PumpStation rdfs:label "pump station" .
:Valve_1 rdfs:label "valve" .
:Odd rdfs:label "a <b>" .
<https://other.org/Pump> rdfs:label "pump" .
:C000042 skos:inScheme <https://example.org/schemes/plant> .
`);

/**
 * The test document with other prefixes and base.
 * @param prefixes The prefixes.
 * @param base The base.
 * @returns The context of the document.
 */
function withDeclarations(prefixes: Record<string, string>, base?: string): IriShapeContext {
    return { graph: DOCUMENT.graph, prefixes, base };
}

describe("IriShape", () => {
    it('defaults to English and warnings', () => {
        const shape = createShape('{rdfs:label}');

        expect(shape.language).toBe('en');
        expect(shape.severity).toBe(SH.Warning);
    });

    describe("resolveNamespace", () => {
        const subject = namedNode(`${PLANT_NAMESPACE}PumpStation`);

        it('takes the namespace of the shape first', () => {
            expect(createShape('{rdfs:label}', { namespace: { iri: 'https://example.org/fixed/' } }).resolveNamespace(subject, DOCUMENT)).toEqual({ kind: 'namespace', namespace: 'https://example.org/fixed/' });
        });

        it('takes the empty prefix of the document, then its base', () => {
            const shape = createShape('{rdfs:label}');

            expect(shape.resolveNamespace(subject, DOCUMENT)).toEqual({ kind: 'namespace', namespace: PLANT_NAMESPACE });
            expect(shape.resolveNamespace(subject, withDeclarations({}, 'https://example.org/base/'))).toEqual({ kind: 'namespace', namespace: 'https://example.org/base/' });
            expect(shape.resolveNamespace(subject, withDeclarations({}))).toEqual({ kind: 'no-namespace' });
        });

        it('refuses a namespace template that gives no absolute namespace', () => {
            expect(createShape('{rdfs:label}', { namespace: '{rdfs:label}/' }).resolveNamespace(subject, DOCUMENT)).toEqual({ kind: 'invalid', part: 'namespace', text: 'pump station/' });
        });

        it('refuses a namespace template that does not end in # or /', () => {
            expect(createShape('{rdfs:label}', { namespace: 'urn:x:' }).resolveNamespace(subject, DOCUMENT)).toEqual({ kind: 'invalid', part: 'namespace', text: 'urn:x:' });
        });
    });

    describe("generate", () => {
        it('is pending while a resource has no label', () => {
            expect(createShape('{rdfs:label|pascal}').generate(namedNode(`${PLANT_NAMESPACE}New`), DOCUMENT)).toEqual({ kind: 'pending', slot: 'rdfs:label' });
        });

        it('names a resource from its label', () => {
            expect(createShape('{rdfs:label|pascal}').generate(namedNode(`${PLANT_NAMESPACE}PumpStation`), DOCUMENT)).toEqual({ kind: 'iri', iri: `${PLANT_NAMESPACE}PumpStation` });
        });

        it('mints under a namespace read from the statements', () => {
            const shape = createShape('C{counter|6}', { namespace: '{skos:inScheme|iri}/' });

            expect(shape.generate(namedNode(`${PLANT_NAMESPACE}C000042`), DOCUMENT, () => 43)).toEqual({ kind: 'iri', iri: 'https://example.org/schemes/plant/C000043' });
        });

        it('refuses a local part that cannot be written in an IRI', () => {
            expect(createShape('{rdfs:label}').generate(namedNode(`${PLANT_NAMESPACE}Odd`), DOCUMENT)).toEqual({ kind: 'invalid', part: 'localPart', text: 'a <b>' });
        });
    });

    describe("validate", () => {
        it('accepts an IRI that follows the shape', () => {
            expect(createShape('{rdfs:label|pascal}').validate(namedNode(`${PLANT_NAMESPACE}PumpStation`), DOCUMENT)).toEqual({ kind: 'conforming' });
        });

        it('tells the IRI a resource should have', () => {
            expect(createShape('{rdfs:label|pascal}').validate(namedNode(`${PLANT_NAMESPACE}Valve_1`), DOCUMENT)).toEqual({ kind: 'nonconforming', expected: `${PLANT_NAMESPACE}Valve` });
        });

        it('accepts any number of a counter, and tells no IRI where the template makes one up', () => {
            const shape = createShape('C{counter|6}');

            expect(shape.validate(namedNode(`${PLANT_NAMESPACE}C000042`), DOCUMENT)).toEqual({ kind: 'conforming' });
            expect(shape.validate(namedNode(`${PLANT_NAMESPACE}Valve_1`), DOCUMENT)).toEqual({ kind: 'nonconforming' });
        });

        it('leaves resources outside the namespace alone', () => {
            expect(createShape('{rdfs:label|pascal}').validate(namedNode('https://other.org/Pump'), DOCUMENT)).toEqual({ kind: 'external' });
        });

        it('reports a pending namespace only for resources in the namespace of the document', () => {
            const shape = createShape('{rdfs:label}', { namespace: '{skos:inScheme|iri}/' });

            expect(shape.validate(namedNode(`${PLANT_NAMESPACE}PumpStation`), DOCUMENT)).toEqual({ kind: 'pending', slot: 'skos:inScheme' });
            expect(shape.validate(namedNode('https://other.org/Pump'), DOCUMENT)).toEqual({ kind: 'external' });
        });

        it('reports a document without a namespace', () => {
            expect(createShape('{rdfs:label}').validate(namedNode(`${PLANT_NAMESPACE}PumpStation`), withDeclarations({}))).toEqual({ kind: 'no-namespace' });
        });
    });
});
