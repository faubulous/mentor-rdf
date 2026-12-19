import * as rdfjs from "@rdfjs/types";
import { rdf } from "../ontologies";
import { GraphScope } from "./graph-scope";
import { IndexedGraph } from "./indexed-graph";
import { QuadIndex } from "./quad-index";
import type { Store } from "./store";

/**
 * Options for creating a {@link DatasetView}.
 */
export interface DatasetViewOptions {
    /**
     * URIs of the named graphs to scope the view to. If undefined, the view spans all quads in the store.
     */
    graphUris?: readonly string[];

    /**
     * Graph terms to scope the view to. Takes precedence over `graphUris`. Use this to scope
     * the view to graphs that cannot be expressed as URIs, such as the default graph.
     */
    graphs?: readonly rdfjs.Quad_Graph[];

    /**
     * A prepared graph scope, read as it is: no inference graphs are added and no graph is
     * dropped as a duplicate. Takes precedence over `graphs` and `graphUris`. Views narrowed with
     * {@link DatasetView.match} share the scope of their view, so it is prepared only once.
     */
    scope?: GraphScope;

    /**
     * Restrict the view to quads with this subject.
     */
    subject?: rdfjs.Term | null;

    /**
     * Restrict the view to quads with this predicate.
     */
    predicate?: rdfjs.Term | null;

    /**
     * Restrict the view to quads with this object.
     */
    object?: rdfjs.Term | null;

    /**
     * Whether to include inferred triples. If undefined, inferred triples are included when a
     * reasoner is available. With graphs, `false` leaves their inference graphs out; without
     * graphs, the view spans every graph of the store and `false` leaves every inference graph
     * out. If `true` without a reasoner, an error is thrown.
     */
    includeInferred?: boolean;
}

/**
 * A lazy, read-only RDF/JS DatasetCore view over a {@link Store}, optionally scoped to a set
 * of graphs and a quad pattern. The view does not copy any quads: iteration, counting and
 * containment checks delegate to the store's indexes, so the view always reflects the current
 * contents of the store.
 */
export class DatasetView implements rdfjs.DatasetCore<rdfjs.Quad>, IndexedGraph {
    private readonly _store: Store;

    private readonly _s: rdfjs.Term | null;

    private readonly _p: rdfjs.Term | null;

    private readonly _o: rdfjs.Term | null;

    /**
     * The graphs the view is scoped to, including inference graphs if enabled.
     * `undefined` means the view spans all graphs; an empty scope means the view is provably empty.
     */
    private readonly _scope?: GraphScope;

    /**
     * Whether the quads of the inference graphs are left out of a view that spans all graphs.
     */
    private readonly _excludeInferred: boolean;

    private _cachedSize?: number;

    private _cachedSizeVersion = -1;

    constructor(store: Store, options: DatasetViewOptions = {}) {
        if (options.includeInferred === true && !store.reasoner) {
            throw new Error('Reasoner is not available to include inferred triples.');
        }

        this._store = store;
        this._s = options.subject ?? null;
        this._p = options.predicate ?? null;
        this._o = options.object ?? null;
        this._scope = options.scope ?? DatasetView._resolveScope(store, options);
        this._excludeInferred = this._scope === undefined && options.includeInferred === false && store.reasoner !== undefined;
    }

    /**
     * Prepares the scope of the given graphs: each graph once, followed by its inference graph
     * when inferred statements are included.
     * @param store The store.
     * @param options The options of the view.
     * @returns The scope, or `undefined` when the view spans all graphs.
     */
    private static _resolveScope(store: Store, options: DatasetViewOptions): GraphScope | undefined {
        const graphs = options.graphs ?? options.graphUris?.map(uri => store.dataFactory.namedNode(uri));

        if (graphs === undefined) {
            return undefined;
        }

        const scope: rdfjs.Quad_Graph[] = [];
        const seen = new Set<string>();

        const push = (graph: rdfjs.Quad_Graph) => {
            const key = graph.termType + ':' + graph.value;

            if (!seen.has(key)) {
                seen.add(key);
                scope.push(graph);
            }
        };

        for (const graph of graphs) {
            push(graph);

            if (options.includeInferred !== false && store.reasoner && graph.termType === 'NamedNode') {
                push(store.dataFactory.namedNode(store.reasoner.targetUriGenerator.getGraphUri(graph.value)));
            }
        }

        return new GraphScope(scope);
    }

    /**
     * Get the number of quads in the view. Computed from the store's indexes and memoized
     * until the store is modified.
     */
    get size(): number {
        if (this._cachedSizeVersion === this._store.version && this._cachedSize !== undefined) {
            return this._cachedSize;
        }

        let n = 0;

        if (this._scope === undefined) {
            n = this._store.countQuads(this._s, this._p, this._o, null);

            if (this._excludeInferred) {
                n -= this._countInferred();
            }
        } else {
            n = this._store.countGraphs(this._scope, this._s, this._p, this._o);
        }

        this._cachedSize = n;
        this._cachedSizeVersion = this._store.version;

        return n;
    }

    /**
     * Count the quads of the view's pattern in the inference graphs of the store.
     */
    private _countInferred(): number {
        let n = 0;

        for (const graphUri of this._store.getGraphs()) {
            if (this._store.isInferenceGraph(graphUri)) {
                n += this._store.countQuads(this._s, this._p, this._o, this._store.dataFactory.namedNode(graphUri));
            }
        }

        return n;
    }

    /**
     * Not supported: the view is read-only.
     * @throws An error indicating that the view is read-only.
     */
    add(_quad: rdfjs.Quad): this {
        throw new Error('DatasetView is read-only. Mutate the underlying Store instead.');
    }

    /**
     * Not supported: the view is read-only.
     * @throws An error indicating that the view is read-only.
     */
    delete(_quad: rdfjs.Quad): this {
        throw new Error('DatasetView is read-only. Mutate the underlying Store instead.');
    }

    /**
     * Indicates if the view contains a specific quad.
     * @param quad The quad to be checked.
     * @returns `true` if the quad matches the view's pattern and scope and exists in the store.
     */
    has(quad: rdfjs.Quad): boolean {
        if (this._s && !this._s.equals(quad.subject)) {
            return false;
        }

        if (this._p && !this._p.equals(quad.predicate)) {
            return false;
        }

        if (this._o && !this._o.equals(quad.object)) {
            return false;
        }

        if (this._scope !== undefined && !this._scope.has(quad.graph)) {
            return false;
        }

        if (this._excludeInferred && this._store.isInferenceGraph(quad.graph)) {
            return false;
        }

        return this._store.has(quad);
    }

    /**
     * Get a new view narrowed to the quads matching the given pattern. The constraints of this
     * view are intersected with the given pattern: a term that conflicts with an existing
     * constraint results in an empty view.
     * @param subject The optional subject.
     * @param predicate The optional predicate.
     * @param object The optional object.
     * @param graph The optional graph.
     * @returns A new read-only dataset view of the matching quads.
     */
    match(subject?: rdfjs.Term | null, predicate?: rdfjs.Term | null, object?: rdfjs.Term | null, graph?: rdfjs.Term | null): DatasetView {
        const s = DatasetView._intersectTerm(this._s, subject);
        const p = DatasetView._intersectTerm(this._p, predicate);
        const o = DatasetView._intersectTerm(this._o, object);

        let scope = this._scope;

        if (graph != null) {
            if (this._excludeInferred && this._store.isInferenceGraph(graph as rdfjs.Quad_Graph)) {
                scope = new GraphScope([]);
            } else if (scope === undefined || scope.has(graph)) {
                scope = new GraphScope([graph as rdfjs.Quad_Graph]);
            } else {
                scope = new GraphScope([]);
            }
        }

        // A conflicting term constraint makes the view provably empty.
        if (s === undefined || p === undefined || o === undefined) {
            scope = new GraphScope([]);
        }

        // The scope of this view is already resolved: a scoped view is narrowed to its graphs as
        // they are, a view spanning all graphs keeps excluding the inference graphs if it does.
        return new DatasetView(this._store, {
            subject: s ?? this._s,
            predicate: p ?? this._p,
            object: o ?? this._o,
            scope,
            includeInferred: scope !== undefined || this._excludeInferred ? false : undefined
        });
    }

    /**
     * Intersect an existing term constraint with an incoming one.
     * @returns The effective term constraint, or `undefined` if the terms conflict.
     */
    private static _intersectTerm(current: rdfjs.Term | null, incoming?: rdfjs.Term | null): rdfjs.Term | null | undefined {
        if (incoming == null) {
            return current;
        }

        if (current == null) {
            return incoming;
        }

        return current.equals(incoming) ? current : undefined;
    }

    /**
     * Get the objects of the statements in the view with a subject and a predicate.
     * @param subject The subject.
     * @param predicate The IRI of the predicate.
     * @returns The objects, once per statement.
     */
    getObjects(subject: rdfjs.Term, predicate: string): rdfjs.Term[] {
        const objects: rdfjs.Term[] = [];

        for (const quad of this.match(subject, this._store.dataFactory.namedNode(predicate))) {
            objects.push(quad.object);
        }

        return objects;
    }

    /**
     * Get the subjects of the statements in the view with a predicate and an object.
     * @param predicate The IRI of the predicate.
     * @param object The object.
     * @returns The subjects, once per statement.
     */
    getSubjects(predicate: string, object: rdfjs.Term): rdfjs.Term[] {
        const subjects: rdfjs.Term[] = [];

        for (const quad of this.match(null, this._store.dataFactory.namedNode(predicate), object)) {
            subjects.push(quad.subject);
        }

        return subjects;
    }

    /**
     * Get the IRIs of the types a subject is stated to have in the view.
     * @param subject The subject.
     * @returns The IRIs of its `rdf:type` objects that are named nodes.
     */
    getTypes(subject: rdfjs.Term): string[] {
        const types: string[] = [];

        for (const quad of this.match(subject, rdf.type)) {
            if (quad.object.termType === 'NamedNode') {
                types.push(quad.object.value);
            }
        }

        return types;
    }

    /**
     * Indicate whether a term is the subject of a statement in the view.
     * @param subject The term.
     * @returns `true` when the view holds a statement about it.
     */
    hasSubject(subject: rdfjs.Term): boolean {
        return !this.match(subject)[Symbol.iterator]().next().done;
    }

    /**
     * Get the subjects of the statements in the view.
     * @returns The subjects, each once, in the order they are found.
     */
    *getAllSubjects(): IterableIterator<rdfjs.Term> {
        const seen = new Set<string>();

        for (const quad of this) {
            const key = QuadIndex.getTermKey(quad.subject);

            if (!seen.has(key)) {
                seen.add(key);

                yield quad.subject;
            }
        }
    }

    [Symbol.iterator](): Iterator<rdfjs.Quad> {
        return this._iterate();
    }

    private *_iterate(): Generator<rdfjs.Quad> {
        if (this._scope === undefined) {
            for (const quad of this._store.matchQuads(this._s, this._p, this._o, null)) {
                if (!this._excludeInferred || !this._store.isInferenceGraph(quad.graph)) {
                    yield quad;
                }
            }
        } else {
            yield* this._store.readGraphs(this._scope, this._s, this._p, this._o);
        }
    }
}
