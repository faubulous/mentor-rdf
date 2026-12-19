import { RdfDataFactory } from "./rdf-data-factory";
import { GraphScope } from "./graph-scope";

const { namedNode, blankNode, defaultGraph } = RdfDataFactory;

const A = namedNode('workspace:///a.ttl');

const B = namedNode('workspace:///b.ttl');

describe('GraphScope', () => {
    it('gives the positions of a graph in the list, a graph listed twice at both', () => {
        const scope = new GraphScope([A, B, A]);

        expect(scope.getPositions(A)).toEqual([0, 2]);
        expect(scope.getPositions(namedNode(B.value))).toEqual([1]);
    });

    it('gives no positions for a graph that is not in the list', () => {
        const scope = new GraphScope([A]);

        expect(scope.getPositions(B)).toEqual([]);
        expect(scope.has(B)).toBe(false);
        expect(new GraphScope([]).has(A)).toBe(false);
    });

    it('tells graph terms of different types with the same value apart', () => {
        const scope = new GraphScope([namedNode('x'), defaultGraph()]);

        expect(scope.has(blankNode('x'))).toBe(false);
        expect(scope.has(namedNode(''))).toBe(false);
        expect(scope.getPositions(defaultGraph())).toEqual([1]);
    });
});
