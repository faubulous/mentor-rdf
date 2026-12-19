import * as rdfjs from "@rdfjs/types";
import * as src from '../ontologies/src';
import { DataFactory } from "rdf-data-factory";
import { RdfStore, RdfStoreIndexNestedMapQuoted, TermDictionaryNumberRecordFullTerms, TermDictionaryQuotedIndexed } from "rdf-stores";
import { rdf, RDF } from '../ontologies';
import { _RDF, _RDFA, _RDFS, _OWL, _SH, _SKOS, _SPARQL, _XSD } from "../ontologies";
import { EventEmitter } from "stream";
import { Reasoner } from "./reasoners/reasoner";
import { RdfXmlParser } from "rdfxml-streaming-parser";
import { toRdflibTerm } from "./utils";
import { IToken, TurtleLexer, TurtleParser, TurtleReader, TurtleQuadReader, QuadReaderError, NQuadsLexer, NQuadsParser, NQuadsReader, createFileBlankNodeIdGenerator } from "@faubulous/mentor-rdf-parsers";
import { DatasetView } from "./dataset-view";
import { GraphScope } from "./graph-scope";

/**
 * The component orders of the store's indexes, layout F (ADR-0013): GSPO and GPOS answer lookups
 * within one graph; SPOG answers lookups of a subject across graphs with one lookup.
 */
const INDEX_COMBINATIONS: ('subject' | 'predicate' | 'object' | 'graph')[][] = [
    ['graph', 'subject', 'predicate', 'object'],
    ['graph', 'predicate', 'object', 'subject'],
    ['subject', 'predicate', 'object', 'graph'],
];

/**
 * The number of graphs from which a lookup with a bound subject reads all graphs at once through
 * the SPOG index, rather than one graph after the other.
 */
const UNION_LOOKUP_MIN_GRAPHS = 4;

/**
 * Indicates an error when a triple is not found in the store.
 */
export class TripleNotFoundError extends Error {
    /**
     * Create a new instance of the error.
     * @param message The error message.
     */
    constructor(subject: rdfjs.Quad_Subject | null, predicate: rdfjs.Quad_Predicate | null, object: rdfjs.Quad_Object | null) {
        super(`No triple was found matching the pattern: ${subject} ${predicate} ${object}`);

        this.name = "TripleNotFoundError";
    }
}

/*
 * A store for RDF triples with support for reasoning.
 */
export class Store implements rdfjs.DatasetCore<rdfjs.Quad> {
    /**
     * The adapted RDF.js triple store implementation. Replaced by {@link clear}.
     *
     * Reads go through `_store.readQuads`, a live iterator over the indexes. The dataset
     * view's `match` is never used for reading: rdf-stores implements it by copying every
     * matching quad into a new store first, which costs hundreds of megabytes and
     * seconds for a graph the size of a workspace vocabulary.
     */
    private _store = Store._createRdfStore();

    /**
     * The RDF dataset view of {@link _store}, used for the mutations and membership
     * checks of the `DatasetCore` interface.
     */
    private _ds: rdfjs.DatasetCore = this._store.asDataset();

    /**
     * The reasoner to be used for inference.
     */
    readonly reasoner?: Reasoner;

    /**
     * A monotonic counter that is incremented on every mutation of the store.
     */
    private _version = 0;

    /**
     * Monotonic counters per graph URI, incremented on every mutation of the graph.
     */
    private readonly _graphVersions = new Map<string, number>();

    /**
     * Get a monotonic counter that is incremented on every mutation of the store.
     * Can be used to cheaply detect whether the store has changed.
     */
    get version(): number {
        return this._version;
    }

    /**
     * Get the number of triples in all graphs of the store.
     */
    get size(): number {
        return this._ds.size;
    }

    /**
     * Get the RDF.js DataFactory used by the store.
     */
    get dataFactory(): rdfjs.DataFactory {
        return this._store.dataFactory;
    }

    /**
     * Create a new RDF triple store.
     * @param reasoner The reasoner to be used for inference.
     */
    constructor(reasoner?: Reasoner) {
        this.reasoner = reasoner;
    }

    [Symbol.iterator](): Iterator<rdfjs.Quad, any, any> {
        return this._ds[Symbol.iterator]();
    }

    /**
     * Get a monotonic counter for a single graph, incremented on every mutation of the graph.
     * Can be used to cheaply detect whether the contents of a graph have changed.
     * @param graphUri A graph URI.
     * @returns The current version of the graph; `0` if the graph was never modified.
     */
    getGraphVersion(graphUri: string): number {
        return this._graphVersions.get(graphUri) ?? 0;
    }

    private _touchGraph(graphUri: string): void {
        this._version++;
        this._graphVersions.set(graphUri, (this._graphVersions.get(graphUri) ?? 0) + 1);
    }

    /**
     * Loads a set of W3C Standard ontologies into the store (RDF, RDFA, RDFS, OWL, SKOS, SHACL, XSD)
     * and the SPARQL Syntax Vocabulary.
     * @deprecated The ontology sources embedded in this package will be removed in the next major
     * release. Import the published Turtle files instead (e.g. `@faubulous/mentor-rdf/ontologies/rdfs.ttl`)
     * and load them with {@link loadTurtle}.
     */
    async loadFrameworkOntologies(executeInference: boolean = true): Promise<void> {
        this.loadTurtle(src.rdf, _RDF, executeInference);
        this.loadTurtle(src.rdfa, _RDFA, executeInference);
        this.loadTurtle(src.rdfs, _RDFS, executeInference);
        this.loadTurtle(src.owl, _OWL, executeInference);
        this.loadTurtle(src.sh, _SH, executeInference);
        this.loadTurtle(src.skos, _SKOS, executeInference);
        this.loadTurtle(src.sparql, _SPARQL, executeInference);
        this.loadTurtle(src.xsd, _XSD, executeInference);
    }

    /**
     * Add a quad to the store. Existing quads with the same subject, predicate, object, and graph will be ignored.
     * @param quad The quad to be added.
     * @returns The store instance.
     */
    add(quad: rdfjs.Quad): this {
        this._ds.add(quad);
        this._touchGraph(quad.graph.value);

        return this;
    }

    /**
     * Delete a quad from the store.
     * @param quad The quad to be deleted.
     * @returns The store instance.
     */
    delete(quad: rdfjs.Quad): this {
        this._ds.delete(quad);
        this._touchGraph(quad.graph.value);

        return this;
    }

    /**
     * Indicates if the store contains a specific quad.
     * @param quad The quad to be checked.
     * @returns `true` if the quad is found in the store, `false` otherwise.
     */
    has(quad: rdfjs.Quad): boolean {
        return this._ds.has(quad);
    }

    /**
     * Get the URIs of the graphs in the triple store.
     * @returns An array of graph URIs in no particular order.
     * @note Every mutation of the store records the graph it touched, so the graphs are the
     * recorded ones that still hold a triple. Matching all triples instead would copy the whole
     * store, which takes seconds for a store holding a large workspace.
     */
    getGraphs(): string[] {
        return Array.from(this._graphVersions.keys()).filter(graphUri => this._hasTriples(graphUri));
    }

    /**
     * Indicates if a graph holds at least one triple, without reading more than one.
     * @param graph The graph term, or its URI with an empty string for the default graph.
     */
    private _hasTriples(graph: rdfjs.Quad_Graph | string): boolean {
        return !this._store.readQuads(null, null, null, this._getGraphTerm(graph)).next().done;
    }

    /**
     * Resolves a graph URI to its term; an empty string denotes the default graph.
     * @param graph The graph term or URI.
     */
    private _getGraphTerm(graph: rdfjs.Quad_Graph | string): rdfjs.Quad_Graph {
        if (typeof graph !== 'string') {
            return graph;
        }

        return graph === '' ? this.dataFactory.defaultGraph() : this.dataFactory.namedNode(graph);
    }

    /**
     * Load a set of triples into the store.
     * @param quads An array of quads to be loaded into the store.
     * @param graphUri The target graph URI.
     * @param executeInference Indicates if inference should be executed after loading the triples.
     * @param clearGraph Indicates if the graph should be cleared before loading.
     * @param onQuad A callback function that will be called for each parsed triple.
     */
    private _remapBlankNodes(quads: rdfjs.Quad[], graphUri: string): rdfjs.Quad[] {
        let h = 5381;
        for (let i = 0; i < graphUri.length; i++) {
            h = (h * 33 ^ graphUri.charCodeAt(i)) | 0;
        }
        const prefix = (h >>> 0).toString(36);
        const idMap = new Map<string, string>();
        const remap = (term: rdfjs.Term): rdfjs.Term => {
            if (term.termType !== 'BlankNode') return term;
            const key = term.value;
            if (!idMap.has(key)) {
                idMap.set(key, `${prefix}_${key}`);
            }
            return this.dataFactory.blankNode(idMap.get(key)!);
        };
        return quads.map(q => this.dataFactory.quad(
            remap(q.subject) as rdfjs.Quad_Subject,
            q.predicate,
            remap(q.object) as rdfjs.Quad_Object,
            q.graph
        ));
    }

    private _loadQuads(quads: rdfjs.Quad[], graphUri: string, executeInference: boolean = true, clearGraph: boolean = true, onQuad?: (quad: rdfjs.Quad) => void) {
        const graph = this.dataFactory.namedNode(graphUri.replace('\\', '\/'));

        // Only clear the graph once if there had been no errors.
        if (clearGraph) {
            this.deleteGraphs([graphUri], true);
        }

        for (let q of quads) {
            this._ds.add(this.dataFactory.quad(q.subject, q.predicate, q.object, graph));

            if (onQuad) {
                onQuad(q);
            }
        }

        this._touchGraph(graph.value);

        if (this.reasoner && executeInference) {
            this._expand(graphUri);
        }
    }

    /**
     * Runs the reasoner over a graph. The reasoner is handed this store rather than the
     * dataset view, so its reads are live iterators and its writes bump the graph versions.
     * @param graphUri The URI of the source graph.
     */
    private _expand(graphUri: string): void {
        if (!this.reasoner) {
            return;
        }

        this.reasoner.expand(this, graphUri);

        this._touchGraph(this.reasoner.targetUriGenerator.getGraphUri(graphUri));
    }

    /**
     * Create an RDF store from Turtle, N3 or N-Triples data.
     * @param input Input string in Turtle, N3 or N-Triples format.
     * @param graphUri URI of the graph to in which the triples will be created.
     * @param executeInference Indicates if inference should be executed after loading the triples.
     * @param clearGraph Indicates if the graph should be cleared before loading.
     * @param onQuad Callback function that will be called for each parsed triple.
     * @returns A promise that resolves to an RDF store.
     */
    loadTurtle(input: string, graphUri: string, executeInference: boolean = true, clearGraph: boolean = true, onQuad?: (quad: rdfjs.Quad) => void): Store {
        const tokens = new TurtleLexer(createFileBlankNodeIdGenerator(graphUri)).tokenize(input).tokens;
        const quads = this._readTurtleQuads(tokens);

        this._loadQuads(quads, graphUri, executeInference, clearGraph, onQuad);

        return this;
    }

    /**
     * Reads the quads of a Turtle token stream. A valid document is read without a syntax
     * tree, which is the fast path. A document the quad reader rejects is parsed with error
     * recovery and read from its syntax tree, so that a partially valid document yields the
     * quads it did before.
     * @param tokens The tokens of the document.
     * @returns The quads of the document.
     */
    private _readTurtleQuads(tokens: IToken[]): rdfjs.Quad[] {
        try {
            return new TurtleQuadReader().read(tokens);
        } catch (error) {
            if (!(error instanceof QuadReaderError)) {
                throw error;
            }

            const cst = new TurtleParser().parse(tokens, false);

            return new TurtleReader().visit(cst) as rdfjs.Quad[];
        }
    }

    /**
     * Create an RDF store from N-Quads data.
     * @param input Input string in N-Quads format.
     * @param graphUri URI of the default graph to use when quads have no graph component.
     * @param executeInference Indicates if inference should be executed after loading the triples.
     * @param clearGraph Indicates if the graph should be cleared before loading.
     * @param onQuad Callback function that will be called for each parsed triple.
     * @returns The store instance.
     */
    loadNQuads(input: string, graphUri: string, executeInference: boolean = true, clearGraph: boolean = true, onQuad?: (quad: rdfjs.Quad) => void): Store {
        const tokens = new NQuadsLexer(createFileBlankNodeIdGenerator(graphUri)).tokenize(input).tokens;
        const cst = new NQuadsParser().parse(tokens, false);
        const quads = new NQuadsReader().visit(cst) as rdfjs.Quad[];

        this._loadQuads(quads, graphUri, executeInference, clearGraph, onQuad);

        return this;
    }

    /**
     * Create an RDF store from RDF/XML data.
     * @param input Input data or stream format to be parsed.
     * @param graphUri URI of the graph to in which the triples will be created.
     * @param executeInference Indicates if inference should be executed after loading the triples.
     * @param clearGraph Indicates if the graph should be cleared before loading.
     * @param onQuad Callback function that will be called for each parsed triple.
     * @returns A promise that resolves to an RDF store.
     */
    async loadFromXmlStream(input: string | EventEmitter, graphUri: string, executeInference: boolean = true, clearGraph: boolean = true, onQuad?: (quad: rdfjs.Quad) => void): Promise<Store> {
        return new Promise((resolve, reject) => {
            let quads: rdfjs.Quad[] = [];

            const parser = new RdfXmlParser();

            if (typeof input === 'string') {
                parser.on('error', (error) => reject(error));
                parser.on('data', (quad) => quads.push(quad));
                parser.on('end', () => {
                    this._loadQuads(this._remapBlankNodes(quads, graphUri), graphUri, executeInference, clearGraph, onQuad);

                    resolve(this);
                });

                parser.write(input);
                parser.end();
            } else {
                parser.import(input)
                    .on('error', (error) => reject(error))
                    .on('data', (quad) => quads.push(quad))
                    .on('end', () => {
                        this._loadQuads(this._remapBlankNodes(quads, graphUri), graphUri, executeInference, clearGraph, onQuad);

                        resolve(this);
                    });
            }
        });
    }

    /**
     * Write the triples in the store into a string in Turtle format.
     * @param sourceGraphUri A graph URI.
     * @param targetFormat Optional mime type of the serialization format (e.g., 'text/turtle').
     * @param targetGraphUri Optional target graph URI. If not provided, the source graph URI will be used for serialization formats that support quads.
     * @param prefixes Optional prefixes to be used in the serialization.
     * @returns A string serialization of the triples in the graph in the specified format.
     */
    async serializeGraph(sourceGraphUri: string, targetFormat: string = 'text/turtle', targetGraphUri?: string, prefixes?: Record<string, string>): Promise<string> {
        // rdflib is only used here. Loading it on demand keeps its module evaluation
        // out of the start-up of every application that imports this package.
        const rdflib = await import("rdflib");

        return new Promise((resolve, reject) => {
            const sourceGraph = this.dataFactory.namedNode(sourceGraphUri);
            const targetGraph = targetGraphUri ? this.dataFactory.namedNode(targetGraphUri) : undefined;
            const store = rdflib.graph();

            // Unfortunately the termType values of RDFJS terms are not directly compatible with rdflib.
            // For serialization, rdflib expectes a compareTerm function to sort blank nodes which does not
            // exist in the RDFJS interface or n3.Terms.
            const g = targetGraph ? toRdflibTerm(targetGraph, rdflib) as any : undefined;

            for (const q of this._store.readQuads(null, null, null, sourceGraph)) {
                const s = toRdflibTerm(q.subject, rdflib) as any;
                const p = toRdflibTerm(q.predicate, rdflib) as any;
                const o = toRdflibTerm(q.object, rdflib) as any;

                store.add(s, p, o, g);
            }

            const callback = (error: any, result?: string) => {
                if (error) {
                    reject(error);
                } else {
                    resolve(result ?? '');
                }
            };

            rdflib.serialize(null, store as any, null, targetFormat, callback, prefixes);
        });
    }

    /**
     * Indicates if the store contains triples in a given graph.
     * @param graphUri A graph URI.
     * @returns `true` if the store contains triples in the graph URI, `false` otherwise.
     */
    hasGraph(graphUri: rdfjs.Quad_Graph | string): boolean {
        return this._hasTriples(graphUri);
    }

    /**
     * Indicates whether a graph holds the triples the reasoner inferred from another graph.
     * @param graph A graph term or URI.
     * @returns `true` if the graph is an inference graph of the reasoner of this store, `false` otherwise or without a reasoner.
     */
    isInferenceGraph(graph: rdfjs.Quad_Graph | string): boolean {
        return this.reasoner !== undefined && this.reasoner.targetUriGenerator.isInferenceGraphUri(graph);
    }

    /**
     * Indicates whether a quad was inferred by the reasoner, i.e. whether it is stored in an inference
     * graph. A triple that is asserted and inferred exists as two quads; only the quad in the inference
     * graph is inferred.
     * @param quad A quad.
     * @returns `true` if the quad is stored in an inference graph, `false` otherwise.
     */
    isInferred(quad: rdfjs.Quad): boolean {
        return this.isInferenceGraph(quad.graph);
    }

    /**
     * Apply inference to the given graph and store the triples in the associated inference graph.
     * @param graphUri A graph URI.
     */
    executeInference(graphUri: rdfjs.Quad_Graph | string) {
        this._expand(typeof graphUri === 'string' ? graphUri : graphUri.value);
    }

    /**
     * Delete named graphs from the store.
     * @param graphUris URIs of the graphs to be deleted; an empty string denotes the default graph.
     * @param includeInferred Whether to also delete the inference graph of each graph, as
     * named by the reasoner's target URI generator. Ignored when the store has no reasoner.
     */
    deleteGraphs(graphUris: string[], includeInferred: boolean = false) {
        const uris = includeInferred && this.reasoner
            ? graphUris.flatMap(uri => [uri, this.reasoner!.targetUriGenerator.getGraphUri(uri)])
            : graphUris;

        for (const graphUri of uris) {
            // Snapshot the quads first: the indexes must not change underneath the iterator.
            const quads = this._store.getQuads(null, null, null, this._getGraphTerm(graphUri));

            for (const quad of quads) {
                this._store.removeQuad(quad);
            }

            if (quads.length > 0) {
                this._touchGraph(graphUri);
            }
        }
    }

    /**
     * Creates an empty rdf-stores store with the indexes of layout F, and the term dictionary and
     * index structure of `RdfStore.createDefault()`.
     */
    private static _createRdfStore(): RdfStore<number> {
        return new RdfStore<number>({
            indexCombinations: INDEX_COMBINATIONS,
            indexConstructor: options => new RdfStoreIndexNestedMapQuoted(options),
            dictionary: new TermDictionaryQuotedIndexed(new TermDictionaryNumberRecordFullTerms()),
            dataFactory: new DataFactory(),
        });
    }

    /**
     * Removes every quad from the store and releases the memory of the underlying store,
     * including its term dictionary, which never shrinks when quads are deleted. The
     * version counters keep increasing so that cached views and validators notice the change.
     */
    clear(): void {
        this._store = Store._createRdfStore();
        this._ds = this._store.asDataset();

        for (const graphUri of this._graphVersions.keys()) {
            this._touchGraph(graphUri);
        }

        this._version++;
    }

    /**
     * Get the URIs of ordered list members in the store.
     * @param graphUris Optional graph URI or array of graph URIs to query.
     * @param listUri URI of the list to get the items from.
     * @returns An array of URIs of the items in the list.
     */
    getListItems(graphUris: string | string[] | undefined, listUri: string): string[] {
        // To do: Fix #10
        const list = listUri.includes(':') ?
            this.dataFactory.namedNode(listUri) :
            this.dataFactory.blankNode(listUri);

        return this._getListItems(graphUris, list).map(t => t.value);
    }

    /**
     * Recursively collect the items of an ordered list.
     * @param graphUris Optional graph URI or array of graph URIs to query.
     * @param subject The list node to collect the items from.
     * @param visited Set of list nodes that have already been visited.
     * @returns An array of the items in the list.
     */
    private _getListItems(graphUris: string | string[] | undefined, subject: rdfjs.Quad_Subject, visited: Set<string> = new Set<string>()): rdfjs.Quad_Subject[] {
        // Guard against cyclic lists, which would otherwise cause infinite recursion.
        if (visited.has(subject.value)) {
            return [];
        }

        visited.add(subject.value);

        const first = Array.from(this.matchAll(graphUris, subject, rdf.first, null));

        if (!first.length) {
            return [];
        }

        const rest = Array.from(this.matchAll(graphUris, subject, rdf.rest, null));

        const firstItem = first[0].object as rdfjs.Quad_Subject;
        const restList = rest[0]?.object as rdfjs.Quad_Subject | undefined;

        // A list node without a rdf:rest property is treated as the last node of the list.
        if (!restList || restList.value === RDF.nil) {
            return [firstItem];
        } else {
            const restItems = this._getListItems(graphUris, restList, visited);

            return [firstItem, ...restItems];
        }
    }

    /**
     * Returns the exact cardinality of the quads matching the pattern.
     * @param subject The optional subject.
     * @param predicate The optional predicate.
     * @param object The optional object.
     * @param graph The optional graph.
     */
    countQuads(subject?: rdfjs.Term | null, predicate?: rdfjs.Term | null, object?: rdfjs.Term | null, graph?: rdfjs.Term | null): number {
        return this._store.countQuads(subject, predicate, object, graph);
    }

    /**
     * Returns a lazy, read-only dataset view of the quads matching the given pattern.
     * Implements the RDF/JS `DatasetCore.match` semantics: a graph names exactly that
     * graph and no graph means every graph of the store, inference graphs included.
     * The result reflects the current contents of the store and does not copy any
     * quads. Because the view iterates the live indexes, do not add or delete quads
     * while iterating it; take a snapshot with `Array.from(...)` first.
     * @param subject The optional subject.
     * @param predicate The optional predicate.
     * @param object The optional object.
     * @param graph The optional graph.
     * @returns A read-only dataset view of the matching quads.
     */
    match(subject?: rdfjs.Term | null, predicate?: rdfjs.Term | null, object?: rdfjs.Term | null, graph?: rdfjs.Term | null): DatasetView {
        return new DatasetView(this, {
            subject: subject ?? null,
            predicate: predicate ?? null,
            object: object ?? null,
            graphs: graph != null ? [graph as rdfjs.Quad_Graph] : undefined,
            includeInferred: graph != null ? false : undefined
        });
    }

    /**
     * Synchronously iterate the quads matching a single pattern. The iterator is live:
     * do not add or delete quads while iterating; take a snapshot with `Array.from(...)` first.
     * @param subject The optional subject.
     * @param predicate The optional predicate.
     * @param object The optional object.
     * @param graph The optional graph.
     */
    *matchQuads(subject?: rdfjs.Term | null, predicate?: rdfjs.Term | null, object?: rdfjs.Term | null, graph?: rdfjs.Term | null): Generator<rdfjs.Quad> {
        yield* this._store.readQuads(subject, predicate, object, graph);
    }

    /**
     * Get an RDF/JS `Source` interface for the store that streams matching quads.
     * Primarily intended for query engines such as Comunica that operate on quad streams.
     * @returns A source that returns a stream of quads for a given pattern.
     */
    asSource(): rdfjs.Source<rdfjs.Quad> {
        return {
            match: (subject?: rdfjs.Term | null, predicate?: rdfjs.Term | null, object?: rdfjs.Term | null, graph?: rdfjs.Term | null) =>
                this._store.match(subject, predicate, object, graph)
        };
    }

    /**
     * Query the store for triples matching the given pattern supporting multiple graphs.
     * The iterator is live: do not add or delete quads while iterating; take a snapshot
     * with `Array.from(...)` first.
     * @param graphUris Optional graph URI or array of graph URIs to query.
     * @param subject A subject URI or null to match any subject.
     * @param predicate A predicate URI or null to match any predicate.
     * @param object An object URI or null to match any object.
     * @param includeInferred Whether to read the inference graphs. With graphs given, `undefined` and
     *  `true` add the inference graph of each graph when a reasoner is available and `false` reads only
     *  the given graphs. Without graphs, `undefined` and `true` read every graph of the store and `false`
     *  reads every graph except the inference graphs. `true` without a reasoner throws.
     */
    *matchAll(graphUris: string | string[] | undefined, subject: rdfjs.Quad_Subject | null, predicate: rdfjs.Quad_Predicate | null, object: rdfjs.Quad_Object | null, includeInferred?: boolean) {
        if (includeInferred && !this.reasoner) {
            throw new Error('Reasoner is not available to include inferred triples.');
        }

        const s = subject as rdfjs.Term | null;
        const p = predicate as rdfjs.Term | null;
        const o = object as rdfjs.Term | null;

        if (graphUris !== undefined) {
            yield* this.readGraphs(this._getGraphScope(graphUris, includeInferred), s, p, o);
        } else if (includeInferred === false && this.reasoner) {
            for (const quad of this._store.readQuads(s, p, o, null)) {
                if (!this.isInferenceGraph(quad.graph)) {
                    yield quad;
                }
            }
        } else {
            yield* this._store.readQuads(s, p, o, null);
        }
    }

    /**
     * Gives the graphs a lookup in some graphs reads: each graph followed by its inference graph,
     * when inferred statements are read.
     * @param graphUris The graph URIs.
     * @param includeInferred Whether to read the inference graphs, as {@link matchAll} takes it.
     */
    private _getGraphScope(graphUris: string | string[], includeInferred?: boolean): GraphScope {
        const graphs: rdfjs.Quad_Graph[] = [];

        for (const graphUri of Array.isArray(graphUris) ? graphUris : [graphUris]) {
            graphs.push(this.dataFactory.namedNode(graphUri));

            if (includeInferred !== false && this.reasoner) {
                graphs.push(this.dataFactory.namedNode(this.reasoner.targetUriGenerator.getGraphUri(graphUri)));
            }
        }

        return new GraphScope(graphs);
    }

    /**
     * Reads the quads of a pattern in a scope of graphs, one graph after the other in the order of
     * the scope, a graph listed twice read twice. Do not change the store while reading, as with
     * {@link matchAll}.
     *
     * With a bound subject and at least {@link UNION_LOOKUP_MIN_GRAPHS} graphs, the SPOG index
     * answers with one lookup across all graphs, and its quads are put in the order of the scope:
     * the result is the same, but a lookup over the hundreds of graphs of a workspace costs about
     * as much as a lookup in one graph.
     * @param scope The graphs, in the order to read them.
     * @param subject A subject or null to match any subject.
     * @param predicate A predicate or null to match any predicate.
     * @param object An object or null to match any object.
     */
    *readGraphs(scope: GraphScope, subject: rdfjs.Term | null, predicate: rdfjs.Term | null, object: rdfjs.Term | null): Generator<rdfjs.Quad> {
        if (subject === null || scope.graphs.length < UNION_LOOKUP_MIN_GRAPHS) {
            for (const graph of scope.graphs) {
                yield* this._store.readQuads(subject, predicate, object, graph);
            }
        } else {
            yield* this._readAcrossGraphs(scope, subject, predicate, object);
        }
    }

    /**
     * Reads the quads of a pattern in a scope with one lookup across all graphs, and gives them in
     * the order of the scope, a quad of a graph listed twice twice.
     * @param scope The graphs, in the order to read them.
     * @param subject A subject.
     * @param predicate A predicate or null to match any predicate.
     * @param object An object or null to match any object.
     */
    private _readAcrossGraphs(scope: GraphScope, subject: rdfjs.Term, predicate: rdfjs.Term | null, object: rdfjs.Term | null): rdfjs.Quad[] {
        const positioned: { position: number, quad: rdfjs.Quad }[] = [];

        for (const quad of this._store.readQuads(subject, predicate, object, null)) {
            for (const position of scope.getPositions(quad.graph)) {
                positioned.push({ position, quad });
            }
        }

        // The sort is stable: the quads of one graph keep the order of the index.
        positioned.sort((a, b) => a.position - b.position);

        return positioned.map(entry => entry.quad);
    }

    /**
     * Counts the quads of a pattern in a scope of graphs, a graph listed twice counted twice, as
     * {@link readGraphs} reads them.
     * @param scope The graphs.
     * @param subject A subject or null to match any subject.
     * @param predicate A predicate or null to match any predicate.
     * @param object An object or null to match any object.
     */
    countGraphs(scope: GraphScope, subject: rdfjs.Term | null, predicate: rdfjs.Term | null, object: rdfjs.Term | null): number {
        let count = 0;

        if (subject === null || scope.graphs.length < UNION_LOOKUP_MIN_GRAPHS) {
            for (const graph of scope.graphs) {
                count += this._store.countQuads(subject, predicate, object, graph);
            }
        } else {
            for (const quad of this._store.readQuads(subject, predicate, object, null)) {
                count += scope.getPositions(quad.graph).length;
            }
        }

        return count;
    }

    /**
     * Indicate if there are triples matching the given pattern in the store.
     * @param graphUris Optional graph URI or array of graph URIs to query.
     * @param subject A subject URI or null to match any subject.
     * @param predicate A predicate URI or null to match any predicate.
     * @param object An object URI or null to match any object.
     * @returns `true` if there are triples matching the pattern, `false` otherwise.
     */
    any(graphUris: string | string[] | undefined, subject: rdfjs.Quad_Subject | null, predicate: rdfjs.Quad_Predicate | null, object: rdfjs.Quad_Object | null, includeInferred?: boolean): boolean {
        return this.matchAll(graphUris, subject, predicate, object, includeInferred).next().done === false;
    }

    /**
     * Get a read-only DatasetCore view of all quads in the specified graphs.
     * The view is lazy and live: it reflects the current contents of the store without
     * copying any quads. If you need an immutable snapshot, copy the view into a new
     * dataset, e.g. `RdfStore.createDefault().asDataset()`.
     * @param graphUris Optional graph URI or array of graph URIs. If undefined, all graphs are included.
     * @param includeInferred Whether to include inferred triples. If undefined, inferred triples
     *  are included when a reasoner is available. If `false`, the inference graphs of the given
     *  graphs are left out, or, without graphs, every inference graph of the store. If `true`
     *  without a reasoner, an error is thrown.
     * @returns A read-only dataset view of the matching quads.
     */
    getDataset(graphUris?: string | string[], includeInferred?: boolean): DatasetView {
        return new DatasetView(this, {
            graphUris: graphUris === undefined ? undefined : Array.isArray(graphUris) ? graphUris : [graphUris],
            includeInferred
        });
    }

    /**
     * Get the first triple matching the given pattern in the store.
     * @param graphUris Optional graph URI or array of graph URIs to query.
     * @param subject A subject URI or null to match any subject.
     * @param predicate A predicate URI or null to match any predicate.
     * @param object An object URI or null to match any object.
     * @returns The first triple that matches the pattern.
     * @throws {TripleNotFoundError} If no triple is found matching the pattern.
     */
    first(graphUris: string | string[] | undefined, subject: rdfjs.Quad_Subject | null, predicate: rdfjs.Quad_Predicate | null, object: rdfjs.Quad_Object | null, includeInferred?: boolean) {
        const result = this.matchAll(graphUris, subject, predicate, object, includeInferred).next().value;

        if (!result) {
            throw new TripleNotFoundError(subject, predicate, object);
        }

        return result;
    }
}