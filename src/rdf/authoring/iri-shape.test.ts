import { SH } from "../../ontologies";
import { RdfDataFactory } from "../rdf-data-factory";
import { IriDocument, IriShape, IriShapeNamespace } from "./iri-shape";
import { IriTemplate } from "./iri-template";
import { parseTurtle } from "./tests/helpers";

const { namedNode } = RdfDataFactory;

const PREFIXES = { rdfs: 'http://www.w3.org/2000/01/rdf-schema#', skos: 'http://www.w3.org/2004/02/skos/core#' };

const PLANT = 'https://example.org/plant#';

const DOCUMENT = parseTurtle(`
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX skos: <http://www.w3.org/2004/02/skos/core#>
PREFIX : <https://example.org/plant#>

:PumpStation rdfs:label "pump station" .
:Valve_1 rdfs:label "valve" .
:Odd rdfs:label "a <b>" .
<https://other.org/Pump> rdfs:label "pump" .
:C000042 skos:inScheme <https://example.org/schemes/plant> .
`);

/**
 * Create a shape with the test prefixes.
 * @param localPart The template of the local part.
 * @param namespace The namespace: an IRI, a template in a string, or none.
 * @returns The shape.
 */
function createShape(localPart: string, namespace?: { iri: string } | string): IriShape {
    let shapeNamespace: IriShapeNamespace | undefined;

    if (typeof namespace === 'string') {
        shapeNamespace = { kind: 'template', template: IriTemplate.parse(namespace, 'namespace', PREFIXES) };
    } else if (namespace) {
        shapeNamespace = { kind: 'fixed', iri: namespace.iri };
    }

    return new IriShape({ id: '_:shape', nodeShapes: ['https://example.org/shapes#ClassShape'], targetClasses: [], namespace: shapeNamespace, localPart: IriTemplate.parse(localPart, 'localPart', PREFIXES) });
}

/**
 * The test document with other prefixes and base.
 * @param prefixes The prefixes.
 * @param base The base.
 * @returns The document.
 */
function withDeclarations(prefixes: Record<string, string>, base?: string): IriDocument {
    return { graph: DOCUMENT.graph, prefixes, base };
}

describe("IriShape", () => {
    it('defaults to English and warnings', () => {
        const shape = createShape('{rdfs:label}');

        expect(shape.language).toBe('en');
        expect(shape.severity).toBe(SH.Warning);
    });

    describe("resolveNamespace", () => {
        const subject = namedNode(`${PLANT}PumpStation`);

        it('takes the namespace of the shape first', () => {
            expect(createShape('{rdfs:label}', { iri: 'https://example.org/fixed/' }).resolveNamespace(subject, DOCUMENT)).toEqual({ kind: 'namespace', namespace: 'https://example.org/fixed/' });
        });

        it('takes the empty prefix of the document, then its base', () => {
            const shape = createShape('{rdfs:label}');

            expect(shape.resolveNamespace(subject, DOCUMENT)).toEqual({ kind: 'namespace', namespace: PLANT });
            expect(shape.resolveNamespace(subject, withDeclarations({}, 'https://example.org/base/'))).toEqual({ kind: 'namespace', namespace: 'https://example.org/base/' });
            expect(shape.resolveNamespace(subject, withDeclarations({}))).toEqual({ kind: 'no-namespace' });
        });

        it('refuses a namespace template that gives no absolute namespace', () => {
            expect(createShape('{rdfs:label}', '{rdfs:label}/').resolveNamespace(subject, DOCUMENT)).toEqual({ kind: 'invalid', part: 'namespace', text: 'pump station/' });
        });
    });

    describe("generate", () => {
        it('is pending while a resource has no label', () => {
            expect(createShape('{rdfs:label|pascal}').generate(namedNode(`${PLANT}New`), DOCUMENT)).toEqual({ kind: 'pending', slot: 'rdfs:label' });
        });

        it('names a resource from its label', () => {
            expect(createShape('{rdfs:label|pascal}').generate(namedNode(`${PLANT}PumpStation`), DOCUMENT)).toEqual({ kind: 'iri', iri: `${PLANT}PumpStation` });
        });

        it('mints under a namespace read from the statements', () => {
            const shape = createShape('C{counter|6}', '{skos:inScheme|iri}/');

            expect(shape.generate(namedNode(`${PLANT}C000042`), DOCUMENT, () => 43)).toEqual({ kind: 'iri', iri: 'https://example.org/schemes/plant/C000043' });
        });

        it('refuses a local part that cannot be written in an IRI', () => {
            expect(createShape('{rdfs:label}').generate(namedNode(`${PLANT}Odd`), DOCUMENT)).toEqual({ kind: 'invalid', part: 'localPart', text: 'a <b>' });
        });
    });

    describe("validate", () => {
        it('accepts an IRI that follows the shape', () => {
            expect(createShape('{rdfs:label|pascal}').validate(namedNode(`${PLANT}PumpStation`), DOCUMENT)).toEqual({ kind: 'conforming' });
        });

        it('tells the IRI a resource should have', () => {
            expect(createShape('{rdfs:label|pascal}').validate(namedNode(`${PLANT}Valve_1`), DOCUMENT)).toEqual({ kind: 'nonconforming', expected: `${PLANT}Valve` });
        });

        it('accepts any number of a counter, and tells no IRI where the template makes one up', () => {
            const shape = createShape('C{counter|6}');

            expect(shape.validate(namedNode(`${PLANT}C000042`), DOCUMENT)).toEqual({ kind: 'conforming' });
            expect(shape.validate(namedNode(`${PLANT}Valve_1`), DOCUMENT)).toEqual({ kind: 'nonconforming' });
        });

        it('leaves resources outside the namespace alone', () => {
            expect(createShape('{rdfs:label|pascal}').validate(namedNode('https://other.org/Pump'), DOCUMENT)).toEqual({ kind: 'external' });
        });

        it('reports a pending namespace only for resources in the namespace of the document', () => {
            const shape = createShape('{rdfs:label}', '{skos:inScheme|iri}/');

            expect(shape.validate(namedNode(`${PLANT}PumpStation`), DOCUMENT)).toEqual({ kind: 'pending', slot: 'skos:inScheme' });
            expect(shape.validate(namedNode('https://other.org/Pump'), DOCUMENT)).toEqual({ kind: 'external' });
        });

        it('reports a document without a namespace', () => {
            expect(createShape('{rdfs:label}').validate(namedNode(`${PLANT}PumpStation`), withDeclarations({}))).toEqual({ kind: 'no-namespace' });
        });
    });
});
