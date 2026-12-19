import * as rdfjs from "@rdfjs/types";

/**
 * The positions of a graph that is not in a scope.
 */
const NO_POSITIONS: readonly number[] = [];

/**
 * A list of graphs prepared for reading: the graphs in the order they are read, a graph listed
 * twice read twice, and the positions of each graph in the list, so that the statements found
 * across all graphs with one lookup can be put in the order of the list without walking it.
 * Prepare a scope once and read it many times; it does not change.
 */
export class GraphScope {
    /**
     * The graphs, in the order they are read.
     */
    readonly graphs: readonly rdfjs.Quad_Graph[];

    /**
     * The positions of each graph in {@link graphs}, by the key of the graph. Built on first use,
     * since a short scope is read one graph after the other and never needs it.
     */
    private _positions?: Map<string, number[]>;

    /**
     * Prepares a list of graphs for reading.
     * @param graphs The graphs, in the order they are read.
     */
    constructor(graphs: readonly rdfjs.Quad_Graph[]) {
        this.graphs = graphs;
    }

    /**
     * Indicates if a graph is in the scope.
     * @param graph The graph term.
     */
    has(graph: rdfjs.Term): boolean {
        return this.getPositions(graph).length > 0;
    }

    /**
     * Gives the positions of a graph in the list, in ascending order.
     * @param graph The graph term.
     * @returns The positions; none when the graph is not in the scope.
     */
    getPositions(graph: rdfjs.Term): readonly number[] {
        this._positions ??= this._indexPositions();

        return this._positions.get(GraphScope._getKey(graph)) ?? NO_POSITIONS;
    }

    /**
     * Records the positions of every graph of the list.
     */
    private _indexPositions(): Map<string, number[]> {
        const positions = new Map<string, number[]>();

        this.graphs.forEach((graph, position) => {
            const key = GraphScope._getKey(graph);
            const graphPositions = positions.get(key);

            if (graphPositions) {
                graphPositions.push(position);
            } else {
                positions.set(key, [position]);
            }
        });

        return positions;
    }

    /**
     * Gives the key of a graph term: the IRI of a named node, which cannot hold a space, or the
     * term type and value of any other graph term.
     * @param graph The graph term.
     */
    private static _getKey(graph: rdfjs.Term): string {
        return graph.termType === 'NamedNode' ? graph.value : graph.termType + ' ' + graph.value;
    }
}
