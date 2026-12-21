import { SKOS } from "../../ontologies";
import { DatasetView } from "../dataset-view";
import { RdfDataFactory } from "../rdf-data-factory";
import { Store } from "../store";
import { CounterAllocator } from "./counter-allocator";
import { IriTemplate } from "./iri-template";
import { createShape, DOCUMENT_PREFIXES, parseTurtle, PLANT_NAMESPACE, PREFIXES } from "./tests/helpers";
import { ValueShape } from "./value-shape";

const { namedNode } = RdfDataFactory;

/**
 * The workspace graph: concepts numbered in the plant namespace and in another one, one of them
 * deprecated, and identifiers numbered by a value template.
 */
const WORKSPACE = parseTurtle(`${DOCUMENT_PREFIXES}
:C001 a skos:Concept ; skos:notation "001-BFO" .
:C007 a skos:Concept ; owl:deprecated true ; skos:notation "035-BFO" .
:Pump a skos:Concept ; skos:notation "BFO-099" .
<https://example.org/other#C099> a skos:Concept ; skos:notation "x-BFO" .
`);

/**
 * The document a resource is minted in, with a number the workspace graph does not have yet.
 */
const DOCUMENT = parseTurtle(`${DOCUMENT_PREFIXES}
:C004 a skos:Concept ; skos:notation "036-BFO" .
:NewConcept1 a skos:Concept .
:NewConcept2 a skos:Concept .
`);

/**
 * Create a value shape for numbered identifiers of concepts.
 * @param lexicalForm The template of the identifier.
 * @returns The shape.
 */
function createIdentifierShape(lexicalForm: string): ValueShape {
    return new ValueShape({
        id: '_:value',
        propertyShape: '_:property',
        targetClassesByNodeShape: new Map([['_:node', [SKOS.Concept]]]),
        path: SKOS.notation,
        lexicalForm: IriTemplate.parse(lexicalForm, 'value', PREFIXES)
    });
}

describe("CounterAllocator", () => {
    it('numbers IRIs after the highest number of their template in the namespace, deprecated resources included', () => {
        const allocator = new CounterAllocator([WORKSPACE.graph]);
        const shape = createShape('C{counter|3}', { namespace: { iri: PLANT_NAMESPACE } });

        expect(shape.generate(namedNode(`${PLANT_NAMESPACE}NewConcept1`), DOCUMENT, pattern => allocator.allocateIriNumber(pattern))).toEqual({ kind: 'iri', iri: `${PLANT_NAMESPACE}C008` });
    });

    it('gives each number once, so that resources minted in one run get numbers of their own', () => {
        const allocator = new CounterAllocator([WORKSPACE.graph, DOCUMENT.graph]);
        const shape = createShape('C{counter|3}', { namespace: { iri: PLANT_NAMESPACE } });
        const mint = (localName: string) => shape.generate(namedNode(PLANT_NAMESPACE + localName), DOCUMENT, pattern => allocator.allocateIriNumber(pattern));

        expect([mint('NewConcept1'), mint('NewConcept2')]).toEqual([
            { kind: 'iri', iri: `${PLANT_NAMESPACE}C008` },
            { kind: 'iri', iri: `${PLANT_NAMESPACE}C009` }
        ]);
    });

    it('counts each template on its own', () => {
        const allocator = new CounterAllocator([WORKSPACE.graph]);
        const other = createShape('C{counter|3}', { namespace: { iri: 'https://example.org/other#' } });
        const terms = createShape('T{counter|3}', { namespace: { iri: PLANT_NAMESPACE } });
        const subject = namedNode(`${PLANT_NAMESPACE}NewConcept1`);

        expect(other.generate(subject, DOCUMENT, pattern => allocator.allocateIriNumber(pattern))).toEqual({ kind: 'iri', iri: 'https://example.org/other#C100' });
        expect(terms.generate(subject, DOCUMENT, pattern => allocator.allocateIriNumber(pattern))).toEqual({ kind: 'iri', iri: `${PLANT_NAMESPACE}T001` });
    });

    it('numbers values after the highest number of the values of the property that fit the template', () => {
        const allocator = new CounterAllocator([WORKSPACE.graph, DOCUMENT.graph]);
        const shape = createIdentifierShape('{counter|3}-BFO');
        const mint = () => shape.generate(namedNode(`${PLANT_NAMESPACE}NewConcept1`), DOCUMENT, pattern => allocator.allocateValueNumber(shape.path, pattern));

        expect([mint(), mint()].map(result => result.kind === 'value' ? result.value.value : result.kind)).toEqual(['037-BFO', '038-BFO']);
    });

    it('counts only in the graphs of a store the caller gives', () => {
        const store = new Store()
            .loadTurtle(`${DOCUMENT_PREFIXES}:C010 a skos:Concept .`, 'urn:included', false)
            .loadTurtle(`${DOCUMENT_PREFIXES}:C500 a skos:Concept .`, 'urn:excluded', false);
        const allocator = new CounterAllocator([new DatasetView(store, { graphUris: ['urn:included'], includeInferred: false })]);
        const shape = createShape('C{counter|3}', { namespace: { iri: PLANT_NAMESPACE } });

        expect(shape.generate(namedNode(`${PLANT_NAMESPACE}NewConcept1`), DOCUMENT, pattern => allocator.allocateIriNumber(pattern))).toEqual({ kind: 'iri', iri: `${PLANT_NAMESPACE}C011` });
    });

    it('starts a counter at 1 in empty graphs', () => {
        const allocator = new CounterAllocator([]);
        const shape = createIdentifierShape('ID-{counter|4}');

        expect(shape.generate(namedNode(`${PLANT_NAMESPACE}NewConcept1`), DOCUMENT, pattern => allocator.allocateValueNumber(shape.path, pattern))).toMatchObject({ kind: 'value', value: { value: 'ID-0001' } });
    });
});
