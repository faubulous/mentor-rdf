import * as rdfjs from '@rdfjs/types';
import { Store } from '../src/rdf/store';
import { rdf } from '../src/ontologies';
import { WorkspaceCorpus } from './workspace-corpus';

/**
 * Measures the store of the tree it is bundled from on a workspace corpus: memory, load, reload
 * and the lookups ADR-0013 names. Bundled once from each tree, its runs alternate between the
 * trees, so both layouts are measured under the same conditions.
 */
export class StoreLayoutBenchmark {
    /**
     * The graphs of the corpus as terms.
     */
    private readonly _graphs: readonly string[];

    /**
     * @param corpus The workspace to load.
     * @param repetitions How often each lookup series is repeated; the median is reported.
     */
    constructor(private readonly corpus: WorkspaceCorpus, private readonly repetitions: number) {
        this._graphs = corpus.graphs;
    }

    /**
     * Runs every measurement once and gives the results by name.
     * @returns Memory in MB, load and reload in ms, lookups in µs per lookup.
     */
    run(): Record<string, number> {
        const heapBefore = StoreLayoutBenchmark._usedHeap();
        const loadStart = performance.now();
        const store = this._load();
        const load = performance.now() - loadStart;
        const memory = (StoreLayoutBenchmark._usedHeap() - heapBefore) / 1024 / 1024;

        return {
            statements: this.corpus.size,
            graphs: this._graphs.length,
            memoryMB: memory,
            loadMs: load,
            reloadMs: this._measureReload(store),
            ...this._measureLookups(store),
        };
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
     * Deletes and adds again the graphs of the largest vocabulary, as when its files are
     * reloaded, and gives the median time.
     * @param store The loaded store.
     */
    private _measureReload(store: Store): number {
        const graphs = this._graphs.filter(graph => graph.startsWith('workspace:///vocabulary-0/'));

        return this._median(() => {
            store.deleteGraphs(graphs);

            for (const graph of graphs) {
                for (const quad of this.corpus.quadsByGraph.get(graph)!) {
                    store.add(quad);
                }
            }
        });
    }

    /**
     * Measures the lookups across all graphs and in one graph, in µs per lookup.
     * @param store The loaded store.
     */
    private _measureLookups(store: Store): Record<string, number> {
        const graphs = [...this._graphs];
        const subjects = this._sampleTerms(quad => quad.subject, 2000);
        const graphsBySubject = this._getGraphsBySubject();
        const subjectGraphs = subjects.map(subject => graphsBySubject.get(subject.value)!);
        const predicates = subjects.map(subject => store.first(graphs, subject as rdfjs.Quad_Subject, null, null, false)!.predicate);
        const objects = this._sampleTerms(quad => quad.object, 300, term => term.termType === 'NamedNode');
        const workspace = store.getDataset(graphs, false);
        const classes = this._sampleTerms(quad => quad.object, 30, term => term.termType === 'NamedNode', quad => quad.predicate.equals(rdf.type));

        return {
            'all graphs (s,?,?) µs': this._perLookup(subjects, (subject) => store.matchAll(graphs, subject as rdfjs.Quad_Subject, null, null, false)),
            'all graphs (s,p,?) µs': this._perLookup(subjects, (subject, i) => store.matchAll(graphs, subject as rdfjs.Quad_Subject, predicates[i], null, false)),
            'all graphs (?,?,o) µs': this._perLookup(objects, (object) => store.matchAll(graphs, null, null, object as rdfjs.Quad_Object, false)),
            'all graphs (?,type,C) µs': this._perLookup(classes, (cls) => store.matchAll(graphs, null, rdf.type, cls as rdfjs.Quad_Object, false)),
            'all graphs view read (s,?,?) µs': this._perLookup(subjects, (subject) => workspace.match(subject)),
            'all graphs view size (s,?,?) µs': this._perLookup(subjects, (subject) => [workspace.match(subject).size]),
            'no graphs (?,?,o) µs': this._perLookup(objects, (object) => store.matchAll(undefined, null, null, object as rdfjs.Quad_Object, false)),
            'one graph (s,?,?) µs': this._perLookup(subjects, (subject, i) => store.matchAll(subjectGraphs[i], subject as rdfjs.Quad_Subject, null, null, false)),
        };
    }

    /**
     * Reads every result of a lookup for each sample and gives the median time per lookup in µs.
     * @param samples The terms to look up.
     * @param lookup Gives the results for a sample and its index.
     */
    private _perLookup(samples: readonly rdfjs.Term[], lookup: (sample: rdfjs.Term, index: number) => Iterable<unknown>): number {
        const total = this._median(() => {
            let results = 0;

            samples.forEach((sample, index) => {
                for (const _ of lookup(sample, index)) {
                    results++;
                }
            });

            return results;
        });

        return total * 1000 / samples.length;
    }

    /**
     * Runs an action once to warm up, then as often as configured, and gives the median in ms.
     * @param action The action to time.
     */
    private _median(action: () => unknown): number {
        action();

        const times: number[] = [];

        for (let i = 0; i < this.repetitions; i++) {
            const start = performance.now();

            action();
            times.push(performance.now() - start);
        }

        times.sort((a, b) => a - b);

        return times[Math.floor(times.length / 2)];
    }

    /**
     * Picks distinct terms of the corpus evenly spread over its statements.
     * @param select Gives the term of a statement.
     * @param count The number of terms to pick.
     * @param acceptTerm Whether a term may be picked.
     * @param acceptQuad Whether the terms of a statement may be picked.
     */
    private _sampleTerms(select: (quad: rdfjs.Quad) => rdfjs.Term, count: number, acceptTerm: (term: rdfjs.Term) => boolean = () => true, acceptQuad: (quad: rdfjs.Quad) => boolean = () => true): rdfjs.Term[] {
        const terms = new Map<string, rdfjs.Term>();

        for (const quads of this.corpus.quadsByGraph.values()) {
            for (const quad of quads) {
                const term = select(quad);

                if (acceptQuad(quad) && acceptTerm(term)) {
                    terms.set(`${term.termType}|${term.value}`, term);
                }
            }
        }

        const all = [...terms.values()];
        const step = Math.max(1, Math.floor(all.length / count));

        return all.filter((_, index) => index % step === 0).slice(0, count);
    }

    /**
     * Gives the graph that holds the statements of each subject, by subject value.
     */
    private _getGraphsBySubject(): Map<string, string> {
        const graphsBySubject = new Map<string, string>();

        for (const [graph, quads] of this.corpus.quadsByGraph) {
            for (const quad of quads) {
                graphsBySubject.set(quad.subject.value, graph);
            }
        }

        return graphsBySubject;
    }

    /**
     * Gives the used heap after a full garbage collection; needs `node --expose-gc`.
     */
    private static _usedHeap(): number {
        (globalThis as { gc?: () => void }).gc?.();
        (globalThis as { gc?: () => void }).gc?.();

        return process.memoryUsage().heapUsed;
    }
}
