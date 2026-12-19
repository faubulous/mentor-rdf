import * as rdfjs from '@rdfjs/types';
import { GraphScope } from '../src/rdf/graph-scope';
import { Store } from '../src/rdf/store';
import { RdfDataFactory } from '../src/rdf/rdf-data-factory';
import { WorkspaceCorpus } from './workspace-corpus';

/**
 * Finds the number of graphs from which one SPOG lookup across all graphs beats reading the
 * graphs one after the other, for lookups with a bound subject.
 */
export class UnionThresholdBenchmark {
    /**
     * The lengths of the graph lists to measure.
     */
    static readonly GRAPH_COUNTS = [1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 64];

    /**
     * @param corpus The workspace to load.
     * @param repetitions How often each lookup series is repeated; the median is reported.
     */
    constructor(private readonly corpus: WorkspaceCorpus, private readonly repetitions: number) { }

    /**
     * Gives, for each length of graph list, the µs per lookup of both ways of reading.
     */
    run(): Record<string, { perGraph: number, union: number }> {
        const store = this._load();
        const subjects = this._sampleSubjects(2000);
        const results: Record<string, { perGraph: number, union: number }> = {};

        for (const count of UnionThresholdBenchmark.GRAPH_COUNTS) {
            const graphLists = subjects.map(([subject, graph], index) => this._graphList(graph, count, index));
            const scopes = graphLists.map(graphs => new GraphScope(graphs));

            results[count] = {
                perGraph: this._perLookup(subjects, (subject, index) => UnionThresholdBenchmark._readPerGraph(store, graphLists[index], subject)),
                union: this._perLookup(subjects, (subject, index) => store.readGraphs(scopes[index], subject, null, null)),
            };
        }

        return results;
    }

    /**
     * Reads the quads of a subject one graph after the other.
     * @param store The store.
     * @param graphs The graphs.
     * @param subject The subject.
     */
    private static *_readPerGraph(store: Store, graphs: readonly rdfjs.Quad_Graph[], subject: rdfjs.Term): Generator<rdfjs.Quad> {
        for (const graph of graphs) {
            yield* store.matchQuads(subject, null, null, graph);
        }
    }

    /**
     * Gives a list of graphs that holds the graph of a subject among others, spread over the
     * workspace, as a document's graph listed with others.
     * @param graph The graph of the subject.
     * @param count The length of the list.
     * @param offset Varies the other graphs per subject.
     */
    private _graphList(graph: string, count: number, offset: number): rdfjs.Quad_Graph[] {
        const graphs = this.corpus.graphs;
        const others = graphs.filter(other => other !== graph);
        const list = [RdfDataFactory.namedNode(graph)];

        for (let i = 1; i < count; i++) {
            list.push(RdfDataFactory.namedNode(others[(offset * 7 + i * 13) % others.length]));
        }

        return list.reverse();
    }

    /**
     * Creates a store holding the corpus.
     */
    private _load(): Store {
        const store = new Store();

        for (const quads of this.corpus.quadsByGraph.values()) {
            for (const quad of quads) {
                store.add(quad);
            }
        }

        return store;
    }

    /**
     * Picks distinct subjects evenly spread over the corpus, each with its graph.
     * @param count The number of subjects.
     */
    private _sampleSubjects(count: number): [rdfjs.Term, string][] {
        const subjects = new Map<string, [rdfjs.Term, string]>();

        for (const [graph, quads] of this.corpus.quadsByGraph) {
            for (const quad of quads) {
                subjects.set(quad.subject.value, [quad.subject, graph]);
            }
        }

        const all = [...subjects.values()];
        const step = Math.max(1, Math.floor(all.length / count));

        return all.filter((_, index) => index % step === 0).slice(0, count);
    }

    /**
     * Reads every result of a lookup for each subject and gives the median µs per lookup.
     * @param subjects The subjects with their graphs.
     * @param lookup Gives the results for a subject and its index.
     */
    private _perLookup(subjects: readonly [rdfjs.Term, string][], lookup: (subject: rdfjs.Term, index: number) => Iterable<unknown>): number {
        const times: number[] = [];

        for (let i = 0; i <= this.repetitions; i++) {
            const start = performance.now();

            subjects.forEach(([subject], index) => {
                for (const _ of lookup(subject, index)) { }
            });

            times.push(performance.now() - start);
        }

        times.shift();
        times.sort((a, b) => a - b);

        return times[Math.floor(times.length / 2)] * 1000 / subjects.length;
    }
}
