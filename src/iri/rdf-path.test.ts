import { RDF } from "../ontologies";
import { RdfDataFactory } from "../rdf/rdf-data-factory";
import { IriTemplateSyntaxError } from "./iri-template-syntax-error";
import { RdfPath } from "./rdf-path";
import { parseTurtle } from "./tests/helpers";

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

describe("RdfPath", () => {
    it('parses prefixed names, IRIs, a and inverse steps', () => {
        const path = RdfPath.parse('^sh:property / <https://example.org/a/b> / a', PREFIXES);

        expect(path.steps).toEqual([
            { predicate: 'http://www.w3.org/ns/shacl#property', inverse: true },
            { predicate: 'https://example.org/a/b', inverse: false },
            { predicate: RDF.type, inverse: false }
        ]);
    });

    it('refuses undeclared prefixes, empty steps and names that are no predicates', () => {
        expect(() => RdfPath.parse('rdfs:label', PREFIXES)).toThrow(IriTemplateSyntaxError);
        expect(() => RdfPath.parse('sh:path/', PREFIXES)).toThrow('names no predicate');
        expect(() => RdfPath.parse('label', PREFIXES)).toThrow('is not a predicate');
    });

    it('follows steps forwards', () => {
        const values = RdfPath.parse('sh:path', PREFIXES).evaluate(namedNode('https://example.org/PersonShape-name'), DOCUMENT.graph);

        expect(values.map(value => value.value)).toEqual(['https://example.org/name']);
    });

    it('follows inverse steps and sequences, each value once', () => {
        const start = namedNode('https://example.org/PersonShape-name');

        expect(RdfPath.parse('^sh:property', PREFIXES).evaluate(start, DOCUMENT.graph).map(value => value.value)).toEqual(['https://example.org/PersonShape', 'https://example.org/AgentShape']);
        expect(RdfPath.parse('^sh:property/sh:targetClass', PREFIXES).evaluate(start, DOCUMENT.graph).map(value => value.value)).toEqual(['https://example.org/Person', 'https://example.org/Agent']);
        expect(RdfPath.parse('^sh:property/sh:property', PREFIXES).evaluate(start, DOCUMENT.graph).map(value => value.value)).toEqual(['https://example.org/PersonShape-name']);
    });

    it('finds nothing along a path without statements', () => {
        expect(RdfPath.parse('sh:path', PREFIXES).evaluate(namedNode('https://example.org/Unknown'), DOCUMENT.graph)).toEqual([]);
    });
});
