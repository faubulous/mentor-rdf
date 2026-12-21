import { RDF, SH, _SH } from "../ontologies";
import { PropertyPathEvaluator } from "./property-path-evaluator";
import { PropertyPathSyntaxError } from "./property-path-syntax-error";
import { QuadIndex } from "./quad-index";
import { RdfDataFactory } from "./rdf-data-factory";
import { declarePrefixes, readTurtle } from "./tests/helpers";

const { namedNode } = RdfDataFactory;

const PREFIXES = { sh: _SH, ex: 'https://example.org/' };

const GRAPH = new QuadIndex(readTurtle(`${declarePrefixes(PREFIXES)}
ex:PersonShape sh:property ex:PersonShape-name ;
    sh:targetClass ex:Person .
ex:AgentShape sh:property ex:PersonShape-name ;
    sh:targetClass ex:Agent .
ex:PersonShape-name sh:path ex:name .
`).quads);

describe("PropertyPathEvaluator", () => {
    it('parses prefixed names, IRIs, a and inverse steps', () => {
        const path = PropertyPathEvaluator.parse('^sh:property / <https://example.org/a/b> / a', PREFIXES);

        expect(path.steps).toEqual([
            { predicate: SH.property, inverse: true },
            { predicate: 'https://example.org/a/b', inverse: false },
            { predicate: RDF.type, inverse: false }
        ]);
    });

    it('refuses undeclared prefixes, empty steps and names that are no predicates', () => {
        expect(() => PropertyPathEvaluator.parse('rdfs:label', PREFIXES)).toThrow(SyntaxError);
        expect(() => PropertyPathEvaluator.parse('sh:path/', PREFIXES)).toThrow('names no predicate');
        expect(() => PropertyPathEvaluator.parse('label', PREFIXES)).toThrow('is not a predicate');
    });

    it('tells where in the path the text that cannot be parsed is', () => {
        /**
         * Gives the text a parse error of a path points at.
         * @param text The path.
         */
        function getErrorText(text: string): string | undefined {
            try {
                PropertyPathEvaluator.parse(text, PREFIXES);
            } catch (error) {
                return error instanceof PropertyPathSyntaxError ? text.slice(error.start, error.end) : undefined;
            }

            return undefined;
        }

        expect(getErrorText('sh:property / ^ rdfs:label')).toBe('rdfs:');
        expect(getErrorText('ex:a/ label ')).toBe('label');
        expect(getErrorText('<https://example.org/a/b>/sh:path/ ')).toBe('');
    });

    it('tells the prefixes a path uses', () => {
        expect(PropertyPathEvaluator.getPrefixes('^sh:property / <https://example.org/a:b> / a / ex:name / sh:path')).toEqual(['sh', 'ex']);
        expect(PropertyPathEvaluator.getPrefixes(':name/ex:')).toEqual(['', 'ex']);
    });

    it('follows steps forwards', () => {
        const values = PropertyPathEvaluator.parse('sh:path', PREFIXES).evaluate(namedNode('https://example.org/PersonShape-name'), GRAPH);

        expect(values.map(value => value.value)).toEqual(['https://example.org/name']);
    });

    it('follows inverse steps and sequences, each value once', () => {
        const start = namedNode('https://example.org/PersonShape-name');

        expect(PropertyPathEvaluator.parse('^sh:property', PREFIXES).evaluate(start, GRAPH).map(value => value.value)).toEqual(['https://example.org/PersonShape', 'https://example.org/AgentShape']);
        expect(PropertyPathEvaluator.parse('^sh:property/sh:targetClass', PREFIXES).evaluate(start, GRAPH).map(value => value.value)).toEqual(['https://example.org/Person', 'https://example.org/Agent']);
        expect(PropertyPathEvaluator.parse('^sh:property/sh:property', PREFIXES).evaluate(start, GRAPH).map(value => value.value)).toEqual(['https://example.org/PersonShape-name']);
    });

    it('finds nothing along a path without statements', () => {
        expect(PropertyPathEvaluator.parse('sh:path', PREFIXES).evaluate(namedNode('https://example.org/Unknown'), GRAPH)).toEqual([]);
    });
});
