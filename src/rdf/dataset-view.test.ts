import { RDF } from "../ontologies";
/// <reference types="vitest/globals" />
import { RdfDataFactory } from "./rdf-data-factory";
import { createStoreFromFile } from "./tests/helpers";
import { OwlReasoner } from "./reasoners/owl-reasoner";
import { DatasetView } from "./dataset-view";
import { GraphScope } from "./graph-scope";
import { Store } from "./store";

describe("DatasetView", () => {
    const p = RdfDataFactory.namedNode("http://example.org/p");
    const q = RdfDataFactory.namedNode("http://example.org/q");
    const g1 = "http://example.org/graph1";
    const g2 = "http://example.org/graph2";

    function createStore(): Store {
        const store = new Store();

        store.add(RdfDataFactory.quad(RdfDataFactory.namedNode("http://example.org/a"), p, RdfDataFactory.literal("1"), RdfDataFactory.namedNode(g1)));
        store.add(RdfDataFactory.quad(RdfDataFactory.namedNode("http://example.org/a"), q, RdfDataFactory.literal("2"), RdfDataFactory.namedNode(g1)));
        store.add(RdfDataFactory.quad(RdfDataFactory.namedNode("http://example.org/b"), p, RdfDataFactory.literal("3"), RdfDataFactory.namedNode(g2)));
        store.add(RdfDataFactory.quad(RdfDataFactory.namedNode("http://example.org/c"), p, RdfDataFactory.literal("4")));

        return store;
    }

    it('invalidates its cached size when the store is cleared', () => {
        const store = createStore();
        const view = store.getDataset();

        expect(view.size).toEqual(4);

        store.clear();

        expect(view.size).toEqual(0);
    });

    it('has a size equal to the number of iterated quads', async () => {
        const reasoner = new OwlReasoner();
        const store = await createStoreFromFile('src/rdf/tests/vocabularies/gist.ttl', reasoner);
        const dataGraph = store.getGraphs().find(g => g.startsWith('file'));

        if (!dataGraph) {
            expect.unreachable();
            return;
        }

        // Unscoped view.
        const all = new DatasetView(store);

        expect(all.size).toEqual(Array.from(all).length);
        expect(all.size).toEqual(store.size);

        // Scoped to a single graph, without inference.
        const data = new DatasetView(store, { graphUris: [dataGraph], includeInferred: false });

        expect(data.size).toEqual(Array.from(data).length);
        expect(data.size).toBeGreaterThan(0);
        expect(data.size).toBeLessThan(store.size);

        // Scoped to a single graph, with inference graphs included by default.
        const dataInferred = new DatasetView(store, { graphUris: [dataGraph] });

        expect(dataInferred.size).toEqual(Array.from(dataInferred).length);
        expect(dataInferred.size).toBeGreaterThan(data.size);

        // Scoped to multiple graphs.
        const multi = new DatasetView(store, { graphUris: store.getGraphs(), includeInferred: false });

        expect(multi.size).toEqual(Array.from(multi).length);
        expect(multi.size).toEqual(store.size);
    });

    it('has a size that respects pattern constraints', () => {
        const store = createStore();
        const view = new DatasetView(store, { predicate: p });

        expect(view.size).toEqual(3);
        expect(view.size).toEqual(Array.from(view).length);
    });

    it('refreshes the memoized size after the store is modified', () => {
        const store = createStore();
        const view = new DatasetView(store, { graphUris: [g1] });

        expect(view.size).toEqual(2);

        store.add(RdfDataFactory.quad(RdfDataFactory.namedNode("http://example.org/d"), p, RdfDataFactory.literal("5"), RdfDataFactory.namedNode(g1)));

        expect(view.size).toEqual(3);
    });

    it('indicates if it contains a quad', () => {
        const store = createStore();
        const view = new DatasetView(store, { graphUris: [g1] });

        const inScope = RdfDataFactory.quad(RdfDataFactory.namedNode("http://example.org/a"), p, RdfDataFactory.literal("1"), RdfDataFactory.namedNode(g1));
        const outOfScope = RdfDataFactory.quad(RdfDataFactory.namedNode("http://example.org/b"), p, RdfDataFactory.literal("3"), RdfDataFactory.namedNode(g2));
        const missing = RdfDataFactory.quad(RdfDataFactory.namedNode("http://example.org/x"), p, RdfDataFactory.literal("1"), RdfDataFactory.namedNode(g1));

        expect(view.has(inScope)).toEqual(true);
        expect(view.has(outOfScope)).toEqual(false);
        expect(view.has(missing)).toEqual(false);

        // A pattern-constrained view must not contain quads that do not match the pattern.
        const constrained = new DatasetView(store, { graphUris: [g1], predicate: q });

        expect(constrained.has(inScope)).toEqual(false);
    });

    it('intersects constraints on chained match calls', () => {
        const store = createStore();
        const a = RdfDataFactory.namedNode("http://example.org/a");
        const view = new DatasetView(store);

        // The subject constraint from the first match must be preserved by the second.
        const chained = view.match(a).match(null, p);

        expect(Array.from(chained).length).toEqual(1);
        expect(chained.size).toEqual(1);

        // A conflicting term constraint results in an empty view.
        const conflicting = view.match(a).match(RdfDataFactory.namedNode("http://example.org/b"));

        expect(Array.from(conflicting).length).toEqual(0);
        expect(conflicting.size).toEqual(0);

        // An equal term constraint keeps the view unchanged.
        const equal = view.match(a).match(a);

        expect(Array.from(equal).length).toEqual(2);
    });

    it('narrows the graph scope on match', () => {
        const store = createStore();
        const view = new DatasetView(store, { graphUris: [g1, g2] });

        // Narrowing to a graph inside the scope.
        const inScope = view.match(null, null, null, RdfDataFactory.namedNode(g1));

        expect(inScope.size).toEqual(2);

        // Narrowing to a graph outside the scope results in an empty view.
        const outOfScope = view.match(null, null, null, RdfDataFactory.namedNode("http://example.org/other"));

        expect(outOfScope.size).toEqual(0);
        expect(Array.from(outOfScope).length).toEqual(0);
    });

    it('reads a prepared scope as it is, a graph listed twice twice', () => {
        const store = createStore();
        const [graph1, graph2] = [g1, g2].map(graph => RdfDataFactory.namedNode(graph));
        const view = new DatasetView(store, { scope: new GraphScope([graph2, graph1, graph2, graph1]), graphUris: [g1] });

        expect(Array.from(view).map(quad => quad.object.value)).toEqual(['3', '1', '2', '3', '1', '2']);
        expect(view.size).toEqual(6);
        expect(Array.from(view.match(RdfDataFactory.namedNode("http://example.org/a"))).map(quad => quad.object.value)).toEqual(['1', '2', '1', '2']);
    });

    it('supports matching quads in the default graph', () => {
        const store = createStore();
        const view = store.match(null, null, null, RdfDataFactory.defaultGraph());

        expect(view.size).toEqual(1);
        expect(Array.from(view).length).toEqual(1);
        expect(Array.from(view)[0].subject.value).toEqual("http://example.org/c");
    });

    it('throws when adding or deleting quads', () => {
        const store = createStore();
        const view = new DatasetView(store);
        const quad = RdfDataFactory.quad(RdfDataFactory.namedNode("http://example.org/x"), p, RdfDataFactory.literal("1"));

        expect(() => view.add(quad)).toThrow();
        expect(() => view.delete(quad)).toThrow();
    });

    it('throws when inference is requested without a reasoner', () => {
        const store = createStore();

        expect(() => new DatasetView(store, { graphUris: [g1], includeInferred: true })).toThrow();
    });

    it('is returned by Store.match with contents equal to matchAll', async () => {
        const reasoner = new OwlReasoner();
        const store = await createStoreFromFile('src/rdf/tests/vocabularies/gist.ttl', reasoner);
        const dataGraph = store.getGraphs().find(g => g.startsWith('file'));

        if (!dataGraph) {
            expect.unreachable();
            return;
        }

        const view = store.match(null, null, null, RdfDataFactory.namedNode(dataGraph));
        const expected = Array.from(store.matchAll(dataGraph, null, null, null, false));

        expect(Array.from(view).length).toEqual(expected.length);
        expect(view.size).toEqual(expected.length);
    });

    it('is returned by Store.getDataset as a live view', () => {
        const store = createStore();
        const dataset = store.getDataset(g1);

        expect(dataset).toBeInstanceOf(DatasetView);
        expect(dataset.size).toEqual(2);

        store.add(RdfDataFactory.quad(RdfDataFactory.namedNode("http://example.org/d"), p, RdfDataFactory.literal("5"), RdfDataFactory.namedNode(g1)));

        expect(dataset.size).toEqual(3);
    });

    it('can be used with Store.asSource to stream quads', () => {
        const store = createStore();
        const source = store.asSource();
        const stream = source.match(null, null, null, null);

        expect(typeof (stream as any).on).toEqual('function');
    });
});

describe("Store versioning", () => {
    const p = RdfDataFactory.namedNode("http://example.org/p");
    const g1 = "http://example.org/graph1";
    const g2 = "http://example.org/graph2";

    it('bumps the version counters on add and delete', () => {
        const store = new Store();
        const quad = RdfDataFactory.quad(RdfDataFactory.namedNode("http://example.org/a"), p, RdfDataFactory.literal("1"), RdfDataFactory.namedNode(g1));

        const v0 = store.version;

        store.add(quad);

        expect(store.version).toBeGreaterThan(v0);
        expect(store.getGraphVersion(g1)).toEqual(1);
        expect(store.getGraphVersion(g2)).toEqual(0);

        store.delete(quad);

        expect(store.getGraphVersion(g1)).toEqual(2);
        expect(store.getGraphVersion(g2)).toEqual(0);
    });

    it('bumps the version counters on loadTurtle and deleteGraphs', async () => {
        const reasoner = new OwlReasoner();
        const store = await createStoreFromFile('src/rdf/tests/vocabularies/gist.ttl', reasoner);
        const dataGraph = store.getGraphs().find(g => g.startsWith('file'));
        const inferenceGraph = store.getGraphs().find(g => !g.startsWith('file'));

        if (!dataGraph || !inferenceGraph) {
            expect.unreachable();
            return;
        }

        const dataVersion = store.getGraphVersion(dataGraph);
        const inferenceVersion = store.getGraphVersion(inferenceGraph);

        expect(dataVersion).toBeGreaterThan(0);
        expect(inferenceVersion).toBeGreaterThan(0);

        store.deleteGraphs([dataGraph]);

        expect(store.getGraphVersion(dataGraph)).toBeGreaterThan(dataVersion);
        expect(store.getGraphVersion(inferenceGraph)).toEqual(inferenceVersion);

        // Deleting an already empty graph does not bump the version.
        const deletedVersion = store.getGraphVersion(dataGraph);

        store.deleteGraphs([dataGraph]);

        expect(store.getGraphVersion(dataGraph)).toEqual(deletedVersion);
    });

    it('bumps the inference graph version on executeInference', () => {
        const reasoner = new OwlReasoner();
        const store = new Store(reasoner);

        store.add(RdfDataFactory.quad(RdfDataFactory.namedNode("http://example.org/a"), p, RdfDataFactory.literal("1"), RdfDataFactory.namedNode(g1)));

        const inferenceGraph = reasoner.targetUriGenerator.getGraphUri(g1);
        const v0 = store.getGraphVersion(inferenceGraph);

        store.executeInference(g1);

        expect(store.getGraphVersion(inferenceGraph)).toBeGreaterThan(v0);
    });
});

describe("DatasetView spanning all graphs", () => {
    const { namedNode, quad, literal } = RdfDataFactory;

    /**
     * Load gist with the OWL reasoner and return the store with its data and inference graph.
     */
    async function createStoreWithInference() {
        const reasoner = new OwlReasoner();
        const store = await createStoreFromFile('src/rdf/tests/vocabularies/gist.ttl', reasoner);
        const dataGraph = store.getGraphs().find(g => g.startsWith('file'))!;
        const inferenceGraph = reasoner.targetUriGenerator.getGraphUri(dataGraph);

        return { store, dataGraph, inferenceGraph };
    }

    it('leaves the inference graphs out when inferred triples are excluded', async () => {
        const { store } = await createStoreWithInference();
        const all = new DatasetView(store);
        const asserted = new DatasetView(store, { includeInferred: false });

        expect(asserted.size).toEqual(Array.from(asserted).length);
        expect(asserted.size).toBeGreaterThan(0);
        expect(asserted.size).toBeLessThan(all.size);
        expect(Array.from(asserted).some(q => store.isInferred(q))).toBe(false);

        const inferred = Array.from(all).find(q => store.isInferred(q))!;

        expect(all.has(inferred)).toBe(true);
        expect(asserted.has(inferred)).toBe(false);
        expect(store.getDataset(undefined, false).size).toEqual(asserted.size);
        expect(new DatasetView(store, { includeInferred: true }).size).toEqual(all.size);
    });

    it('keeps the exclusion when narrowed', async () => {
        const { store, inferenceGraph } = await createStoreWithInference();
        const all = new DatasetView(store);
        const asserted = new DatasetView(store, { includeInferred: false });
        const inferred = Array.from(all).find(q => store.isInferred(q))!;
        const bySubject = asserted.match(inferred.subject);

        expect(bySubject.size).toEqual(Array.from(bySubject).length);
        expect(Array.from(bySubject).some(q => store.isInferred(q))).toBe(false);
        expect(asserted.match(null, null, null, namedNode(inferenceGraph)).size).toEqual(0);
        expect(all.match(null, null, null, namedNode(inferenceGraph)).size).toBeGreaterThan(0);
        expect(all.match(null, null, null).size).toEqual(store.size);
    });

    it('narrows a scoped view to its graphs as they are', async () => {
        const { store, dataGraph, inferenceGraph } = await createStoreWithInference();
        const expanded = new DatasetView(store, { graphUris: [dataGraph] });
        const scoped = new DatasetView(store, { graphUris: [dataGraph], includeInferred: false });

        // Narrowing does not add the inference graph to a view that left it out, nor drop it from one that has it.
        expect(scoped.match(null, null, null).size).toEqual(scoped.size);
        expect(expanded.match(null, null, null).size).toEqual(expanded.size);
        expect(expanded.match(null, null, null, namedNode(inferenceGraph)).size).toBeGreaterThan(0);
        expect(scoped.match(null, null, null, namedNode(inferenceGraph)).size).toEqual(0);
    });

    it('refreshes the size after the store changes', async () => {
        const { store, dataGraph, inferenceGraph } = await createStoreWithInference();
        const asserted = new DatasetView(store, { includeInferred: false });
        const size = asserted.size;

        store.add(quad(namedNode('http://example.org/a'), namedNode('http://example.org/p'), literal('1'), namedNode(dataGraph)));

        expect(asserted.size).toEqual(size + 1);

        store.add(quad(namedNode('http://example.org/a'), namedNode('http://example.org/p'), literal('2'), namedNode(inferenceGraph)));

        expect(asserted.size).toEqual(size + 1);
        expect(asserted.size).toEqual(Array.from(asserted).length);
    });
});

describe("DatasetView as an indexed graph", () => {
    const { namedNode, literal, quad } = RdfDataFactory;
    const ex = (name: string) => namedNode(`http://example.org/${name}`);
    const g1 = "http://example.org/graph1";
    const g2 = "http://example.org/graph2";

    /**
     * Create a store with statements in two graphs.
     * @returns The store.
     */
    function createStore(): Store {
        const store = new Store();

        store.add(quad(ex("a"), namedNode(RDF.type), ex("Pump"), namedNode(g1)));
        store.add(quad(ex("a"), namedNode(RDF.type), literal("not a class"), namedNode(g1)));
        store.add(quad(ex("a"), ex("label"), literal("pump"), namedNode(g1)));
        store.add(quad(ex("b"), ex("part"), ex("a"), namedNode(g1)));
        store.add(quad(ex("c"), ex("part"), ex("a"), namedNode(g2)));

        return store;
    }

    it('looks up objects, subjects and types within its graphs', () => {
        const view = new DatasetView(createStore(), { graphUris: [g1] });

        expect(view.getObjects(ex("a"), "http://example.org/label").map(term => term.value)).toEqual(["pump"]);
        expect(view.getSubjects("http://example.org/part", ex("a")).map(term => term.value)).toEqual(["http://example.org/b"]);
        expect(view.getTypes(ex("a"))).toEqual(["http://example.org/Pump"]);
    });

    it('tells its subjects, each once', () => {
        const view = new DatasetView(createStore(), { graphUris: [g1] });

        expect(view.hasSubject(ex("a"))).toBe(true);
        expect(view.hasSubject(ex("c"))).toBe(false);
        expect([...view.getAllSubjects()].map(term => term.value)).toEqual(["http://example.org/a", "http://example.org/b"]);
    });
});
