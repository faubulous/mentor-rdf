import { RDF } from "../ontologies";
import { PropertyPath } from "./property-path";
import { RdfDataFactory } from "./rdf-data-factory";
import { parseTurtle } from "./authoring/tests/helpers";

const { namedNode } = RdfDataFactory;

const PREFIXES = { sh: 'http://www.w3.org/ns/shacl#', ex: 'https://example.org/' };

const DOCUMENT = parseTurtle(`
PREFIX sh: <http://www.w3.org/ns/shacl#>
PREFIX ex: <https://example.org/>

ex:PersonShape sh:property ex:PersonShape-name ;
    sh:targetClass ex:Person .
ex:AgentShape sh:property ex:PersonShape-name ;
    sh:targetClass ex:Agent .
ex:PersonShape-name sh:path ex:name .
`);

describe("PropertyPath", () => {
    it('parses prefixed names, IRIs, a and inverse steps', () => {
        const path = PropertyPath.parse('^sh:property / <https://example.org/a/b> / a', PREFIXES);

        expect(path.steps).toEqual([
            { predicate: 'http://www.w3.org/ns/shacl#property', inverse: true },
            { predicate: 'https://example.org/a/b', inverse: false },
            { predicate: RDF.type, inverse: false }
        ]);
    });

    it('refuses undeclared prefixes, empty steps and names that are no predicates', () => {
        expect(() => PropertyPath.parse('rdfs:label', PREFIXES)).toThrow(SyntaxError);
        expect(() => PropertyPath.parse('sh:path/', PREFIXES)).toThrow('names no predicate');
        expect(() => PropertyPath.parse('label', PREFIXES)).toThrow('is not a predicate');
    });

    it('follows steps forwards', () => {
        const values = PropertyPath.parse('sh:path', PREFIXES).evaluate(namedNode('https://example.org/PersonShape-name'), DOCUMENT.graph);

        expect(values.map(value => value.value)).toEqual(['https://example.org/name']);
    });

    it('follows inverse steps and sequences, each value once', () => {
        const start = namedNode('https://example.org/PersonShape-name');

        expect(PropertyPath.parse('^sh:property', PREFIXES).evaluate(start, DOCUMENT.graph).map(value => value.value)).toEqual(['https://example.org/PersonShape', 'https://example.org/AgentShape']);
        expect(PropertyPath.parse('^sh:property/sh:targetClass', PREFIXES).evaluate(start, DOCUMENT.graph).map(value => value.value)).toEqual(['https://example.org/Person', 'https://example.org/Agent']);
        expect(PropertyPath.parse('^sh:property/sh:property', PREFIXES).evaluate(start, DOCUMENT.graph).map(value => value.value)).toEqual(['https://example.org/PersonShape-name']);
    });

    it('finds nothing along a path without statements', () => {
        expect(PropertyPath.parse('sh:path', PREFIXES).evaluate(namedNode('https://example.org/Unknown'), DOCUMENT.graph)).toEqual([]);
    });
});
