import { SKOS } from "../../ontologies";
import { RdfDataFactory } from "../rdf-data-factory";
import { MintingGraph } from "./minting-graph";
import { DOCUMENT_PREFIXES, parseTurtle, PLANT_NAMESPACE } from "./tests/helpers";

const { literal, namedNode } = RdfDataFactory;

const PROVISIONAL = namedNode(`${PLANT_NAMESPACE}NewResource1`);

const MINTED = namedNode(`${PLANT_NAMESPACE}Pump`);

const SCHEME = namedNode(`${PLANT_NAMESPACE}Plant`);

/**
 * Create the graph of a provisional resource in a scheme that lists it, renamed to its new IRI.
 * @returns The graph.
 */
function createRenamedGraph(): MintingGraph {
    const document = parseTurtle(`${DOCUMENT_PREFIXES}
:NewResource1 a skos:Concept ; skos:prefLabel "pump" ; skos:inScheme :Plant .
:Plant skos:hasTopConcept :NewResource1 .
`);
    const graph = new MintingGraph(document.graph, PROVISIONAL);

    graph.rename(MINTED);

    return graph;
}

describe("MintingGraph", () => {
    it('describes the resource by its new IRI, as subject and as object', () => {
        const graph = createRenamedGraph();

        expect(graph.getObjects(MINTED, SKOS.prefLabel)).toEqual([literal('pump')]);
        expect(graph.getObjects(SCHEME, SKOS.hasTopConcept)).toEqual([MINTED]);
        expect(graph.getSubjects(SKOS.hasTopConcept, MINTED)).toEqual([SCHEME]);
        expect(graph.getTypes(MINTED)).toEqual([SKOS.Concept]);
    });

    it('no longer describes the resource by the IRI it had', () => {
        const graph = createRenamedGraph();

        expect(graph.getObjects(PROVISIONAL, SKOS.prefLabel)).toEqual([]);
        expect(graph.getSubjects(SKOS.hasTopConcept, PROVISIONAL)).toEqual([]);
        expect(graph.hasSubject(PROVISIONAL)).toBe(false);
        expect([...graph.getAllSubjects()].map(subject => subject.value).sort()).toEqual([MINTED.value, SCHEME.value].sort());
    });

    it('adds the generated values of the resource', () => {
        const graph = createRenamedGraph();

        graph.addValue(SKOS.notation, literal('P-1'));

        expect(graph.getObjects(MINTED, SKOS.notation)).toEqual([literal('P-1')]);
        expect(graph.getSubjects(SKOS.notation, literal('P-1'))).toEqual([MINTED]);
    });
});
