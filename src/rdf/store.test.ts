/// <reference types="vitest/globals" />
import * as rdfjs from "@rdfjs/types";
import { RdfDataFactory } from "./rdf-data-factory";
import { createStoreFromFile, createStoreFromString, createStoreFromXmlFile, loadFile, readFile } from "./tests/helpers";
import { GraphScope } from "./graph-scope";
import { OwlReasoner } from "./reasoners/owl-reasoner";
import { Store } from "./store";
import { StoreFactory } from "./store-factory";
import { TurtleParser } from "@faubulous/mentor-rdf-parsers";
import { gist } from "./tests/vocabularies/gist";
import { _OWL, _RDF, _RDFA, _RDFS, _SH, _SKOS, _SPARQL, _XSD } from "../ontologies";

describe("Store", () => {
    const turtle = '@prefix ex: <http://example.org/> . ex:s ex:p ex:o . ex:s ex:q "x" .';

    it('loads valid Turtle data without the grammar parser', () => {
        const parse = vi.spyOn(TurtleParser.prototype, 'parse');
        const store = new Store();

        store.loadTurtle(turtle, 'http://example.org/graph', false);

        expect(store.size).toBe(2);
        expect(parse).not.toHaveBeenCalled();

        parse.mockRestore();
    });

    it('falls back to the grammar parser for Turtle data with a syntax error', () => {
        const parse = vi.spyOn(TurtleParser.prototype, 'parse');
        const store = new Store();

        // The syntax tree reader rejects the recovered tree, as it did before the quad reader.
        expect(() => store.loadTurtle(turtle + ' ex:s ex:r .', 'http://example.org/graph', false)).toThrow();
        expect(parse).toHaveBeenCalledTimes(1);

        parse.mockRestore();
    });

    it('can load string data in Turtle format', async () => {
        const store = await createStoreFromString('src/rdf/tests/vocabularies/emmo.ttl');

        expect(store.size).toBeGreaterThan(0);
    });

    it('can load stream data in Turtle format', async () => {
        const store = await createStoreFromFile('src/rdf/tests/vocabularies/gist.ttl');

        expect(store.size).toBeGreaterThan(0);
    });

    it('can load a file in Turtle format', async () => {
        const store = await createStoreFromFile('src/rdf/tests/vocabularies/gist.ttl');

        expect(store.size).toBeGreaterThan(0);
    });

    it('can load a file in N3 format', async () => {
        const store = await createStoreFromFile('src/rdf/tests/vocabularies/schema-nt.nt');

        expect(store.size).toBeGreaterThan(0);
    });

    it('can load a file in NQ format', async () => {
        const store = await createStoreFromFile('src/rdf/tests/vocabularies/schema-nq.nq');

        expect(store.size).toBeGreaterThan(0);
    });

    it('can provide parsed triples to a callback', async () => {
        let n = 0;

        const store = await createStoreFromFile('src/rdf/tests/vocabularies/gist.ttl', undefined, (quad) => {
            expect(quad).toBeDefined();

            n++;
        });

        expect(store.size).toEqual(n);
    });

    it('clears the target graph before loading from stream', async () => {
        // Enable reasoning to check that the inference graph is cleared as well.
        const store = new Store();
        const graph = "http://localhost/test";

        let n = 0;

        await loadFile(store, 'src/rdf/tests/vocabularies/gist.ttl', graph, (quad) => {
            expect(quad).toBeDefined();

            n++;
        });

        expect(n).toBeGreaterThan(0);
        expect(store.size).toEqual(n);

        // We expect the graph to be cleared before loading the new triples.
        n = 0;

        await loadFile(store, 'src/rdf/tests/vocabularies/skos.ttl', graph, (quad) => {
            expect(quad).toBeDefined();

            n++;
        });

        expect(n).toBeGreaterThan(0);
        expect(store.size).toEqual(n);

        // We expect the graph only to be cleared if the file is loaded successfully.
        try {
            await loadFile(store, 'src/rdf/tests/cases/invalid-missing-semicolon.ttl', graph);

            expect.unreachable();
        }
        catch (e) {
            expect(e).toBeDefined();
            expect(store.size).toEqual(n);
        }
    });

    it('asserts the file URI as graph URI', async () => {
        const reasoner = new OwlReasoner();
        const store = await createStoreFromFile('src/rdf/tests/vocabularies/gist.ttl', reasoner);

        const actual = store.getGraphs();

        expect(actual.length).toEqual(2);
    });

    it('lists the graphs triples were added to', () => {
        const store = new Store();

        store.add(RdfDataFactory.quad(RdfDataFactory.namedNode('http://example.org/s'), RdfDataFactory.namedNode('http://example.org/p'), RdfDataFactory.literal('o'), RdfDataFactory.namedNode('http://example.org/a')));
        store.add(RdfDataFactory.quad(RdfDataFactory.namedNode('http://example.org/s'), RdfDataFactory.namedNode('http://example.org/p'), RdfDataFactory.literal('o'), RdfDataFactory.namedNode('http://example.org/b')));
        store.add(RdfDataFactory.quad(RdfDataFactory.namedNode('http://example.org/s'), RdfDataFactory.namedNode('http://example.org/p'), RdfDataFactory.literal('o')));

        expect(store.getGraphs().sort()).toEqual(['', 'http://example.org/a', 'http://example.org/b']);
    });

    it('does not list graphs that were emptied or deleted', () => {
        const store = new Store();
        const quad = RdfDataFactory.quad(RdfDataFactory.namedNode('http://example.org/s'), RdfDataFactory.namedNode('http://example.org/p'), RdfDataFactory.literal('o'), RdfDataFactory.namedNode('http://example.org/a'));

        store.add(quad);
        store.add(RdfDataFactory.quad(RdfDataFactory.namedNode('http://example.org/s'), RdfDataFactory.namedNode('http://example.org/p'), RdfDataFactory.literal('o'), RdfDataFactory.namedNode('http://example.org/b')));
        store.delete(quad);
        store.deleteGraphs(['http://example.org/b']);

        expect(store.getGraphs()).toEqual([]);
    });

    it('throws error on invalid files', async () => {
        const reasoner = new OwlReasoner();

        try {
            await createStoreFromFile('src/rdf/tests/cases/invalid-missing-semicolon.ttl', reasoner);

            expect.unreachable();
        }
        catch (e) {
            expect(e).toBeDefined();
        }

        try {
            await createStoreFromFile('src/rdf/tests/cases/nonexistent-file.ttl', reasoner);

            expect.unreachable();
        }
        catch (e) {
            expect(e).toBeDefined();
        }
    });

    it('can match triples in multiple graphs', async () => {
        const reasoner = new OwlReasoner();
        const store = await createStoreFromFile('src/rdf/tests/vocabularies/gist.ttl', reasoner);

        const actual = store.getGraphs().sort();

        expect(actual.length).toEqual(2);

        const x = Array.from(store.matchAll(actual[0], null, null, null)).length;

        expect(x).toBeGreaterThan(0);

        const y = Array.from(store.matchAll(actual[1], null, null, null)).length;

        expect(y).toBeGreaterThan(0);
        expect(y).not.toEqual(x);

        const z = Array.from(store.matchAll(actual, null, null, null)).length;

        expect(z).toEqual(x + y);

        try {
            // We need to consume the iterator to trigger the error.
            Array.from(new Store().matchAll("http://example.org/", null, null, null, true));

            expect.unreachable();
        } catch (e) {
            expect(e).toBeDefined();
        }
    });


    it('can load standard vocabularies from memory', async () => {
        const store = new Store();

        await store.loadFrameworkOntologies();

        const actual = store.getGraphs().sort();
        const expected = [
            "http://www.w3.org/1999/02/22-rdf-syntax-ns#",
            "http://www.w3.org/2000/01/rdf-schema#",
            "http://www.w3.org/2001/XMLSchema#",
            "http://www.w3.org/2002/07/owl#",
            "http://www.w3.org/2004/02/skos/core#",
            "http://www.w3.org/ns/rdfa#",
            "http://www.w3.org/ns/shacl#",
            "https://w3id.org/sparql-syntax#",
        ].sort();

        expect(actual).toEqual(expected);
    });

    it('ships a SPARQL Syntax ontology that is in sync with @faubulous/mentor-rdf-parsers', async () => {
        // The source of truth for the SPARQL Syntax Vocabulary is the parsers
        // package; `npm run build:ontologies` refreshes the local copy.
        const local = await readFile('src/ontologies/sparql.ttl');
        const source = await readFile('node_modules/@faubulous/mentor-rdf-parsers/vocab/sparql-syntax.ttl');

        expect(local).toEqual(source);
    });

    it('publishes framework ontology Turtle files that load the same graphs as the embedded sources', async () => {
        // Consumers import the published `src/ontologies/*.ttl` files through the
        // `./ontologies/*.ttl` package export instead of the deprecated embedded sources.
        const graphUris = { rdf: _RDF, rdfa: _RDFA, rdfs: _RDFS, owl: _OWL, sh: _SH, skos: _SKOS, sparql: _SPARQL, xsd: _XSD };
        const embedded = new Store();
        const published = new Store();

        await embedded.loadFrameworkOntologies(false);

        for (const [name, graphUri] of Object.entries(graphUris)) {
            published.loadTurtle(await readFile(`src/ontologies/${name}.ttl`), graphUri, false);
        }

        expect(published.getGraphs().sort()).toEqual(embedded.getGraphs().sort());

        for (const graphUri of Object.values(graphUris)) {
            const graph = RdfDataFactory.namedNode(graphUri);

            expect(published.countQuads(null, null, null, graph)).toEqual(embedded.countQuads(null, null, null, graph));
        }
    });

    it('embeds the framework ontology Turtle files unchanged', async () => {
        // `npm run build:ontologies` generates the embedded sources from the Turtle files; escape
        // sequences such as the backslashes in the XSD patterns must survive the embedding.
        const embedded = await import('../ontologies/src');

        for (const name of ['rdf', 'rdfa', 'rdfs', 'owl', 'sh', 'skos', 'sparql', 'xsd'] as const) {
            expect(embedded[name], name).toEqual(await readFile(`src/ontologies/${name}.ttl`));
        }
    });

    it('respects the executeInference parameter in loadFrameworkOntologies', async () => {
        const reasoner = new OwlReasoner();
        const storeWithInference = new Store(reasoner);
        const storeWithoutInference = new Store(reasoner);

        // Load with inference (default behavior)
        await storeWithInference.loadFrameworkOntologies(true);

        // Load without inference
        await storeWithoutInference.loadFrameworkOntologies(false);

        const graphsWithInference = storeWithInference.getGraphs();
        const graphsWithoutInference = storeWithoutInference.getGraphs();

        // With inference enabled, we expect 16 graphs (8 data + 8 inference)
        expect(graphsWithInference.length).toEqual(16);

        // Without inference, we expect only 8 data graphs
        expect(graphsWithoutInference.length).toEqual(8);

        // Verify that the store without inference has no inference graphs
        const inferenceGraphUri = reasoner.targetUriGenerator.getGraphUri("http://www.w3.org/2002/07/owl#");
        expect(storeWithInference.hasGraph(inferenceGraphUri)).toBeTruthy();
        expect(storeWithoutInference.hasGraph(inferenceGraphUri)).toBeFalsy();
    });

    it('can indicate if a graph contains triples', async () => {
        const reasoner = new OwlReasoner();
        const store = await createStoreFromFile('src/rdf/tests/vocabularies/gist.ttl', reasoner);

        let dataGraph = store.getGraphs().find(g => g.startsWith('file'));

        if (!dataGraph) {
            expect.unreachable();
        }

        let inferenceGraph = reasoner.targetUriGenerator.getGraphUri(dataGraph);

        expect(store.hasGraph(dataGraph)).toBeTruthy();
        expect(store.hasGraph(inferenceGraph)).toBeTruthy();

        dataGraph = "file:///nonexistent";
        inferenceGraph = reasoner.targetUriGenerator.getGraphUri(dataGraph);

        expect(store.hasGraph(dataGraph)).toBeFalsy();
        expect(store.hasGraph(inferenceGraph)).toBeFalsy();
    });

    it('can run reasoning on a graph', async () => {
        const reasoner = new OwlReasoner();
        const store = await createStoreFromFile('src/rdf/tests/vocabularies/gist.ttl', reasoner);

        let dataGraph = store.getGraphs().find(g => g.startsWith('file'));

        if (!dataGraph) {
            expect.unreachable();
        }

        let inferenceGraph = reasoner.targetUriGenerator.getGraphUri(dataGraph);

        store.deleteGraphs([inferenceGraph]);

        expect(store.hasGraph(inferenceGraph)).toBeFalsy();

        await store.executeInference(dataGraph);

        expect(store.hasGraph(inferenceGraph)).toBeTruthy();
    });

    it('does not alter the graph array provided to match', async () => {
        const reasoner = new OwlReasoner();
        const store = await createStoreFromFile('src/rdf/tests/vocabularies/gist.ttl', reasoner);

        let graphs = store.getGraphs();

        expect(graphs.length).toEqual(2);

        store.matchAll(graphs, gist.Account, null, null, false);

        expect(graphs.length).toEqual(2);

        store.matchAll(graphs, gist.Account, null, null, true);

        expect(graphs.length).toEqual(2);
    });

    it('can return the members of a collection in order', async () => {
        const reasoner = new OwlReasoner();
        const store = await createStoreFromFile('src/rdf/tests/cases/valid-collection.ttl', reasoner);

        let graphs = store.getGraphs();

        let expected = [
            "http://example.org/concept2",
            "http://example.org/concept1",
            "http://example.org/concept3",
        ];
        let actual = store.getListItems(graphs, "http://example.org/Collection");

        expect(actual).toEqual(expected);
    });

    it('can return the members of a malformed collection', async () => {
        const reasoner = new OwlReasoner();
        const store = await createStoreFromFile('src/rdf/tests/cases/invalid-collection-list.ttl', reasoner);

        let graphs = store.getGraphs();

        // A cyclic list must not cause infinite recursion.
        let actual = store.getListItems(graphs, "http://example.org/cyclicListNode");

        expect(actual).toEqual(["http://example.org/concept1"]);

        // A list node without a rdf:rest property is the last node of the list.
        actual = store.getListItems(graphs, "http://example.org/truncatedListNode");

        expect(actual).toEqual(["http://example.org/concept2"]);
    });

    it('can write a graph into a Turtle formatted string', async () => {
        const reasoner = new OwlReasoner();
        const store = await createStoreFromFile('src/rdf/tests/vocabularies/gist.ttl', reasoner);

        let dataGraph = store.getGraphs().find(g => g.startsWith('file'));

        if (!dataGraph) {
            expect.unreachable();
        }

        let actual = await store.serializeGraph(dataGraph);

        expect(actual).toBeDefined();
        expect(actual.length).toBeGreaterThan(0);
    });

    it('can write a graph into a RDF/XML formatted string', async () => {
        const reasoner = new OwlReasoner();
        const store = await createStoreFromFile('src/rdf/tests/vocabularies/gist.ttl', reasoner);

        let dataGraph = store.getGraphs().find(g => g.startsWith('file'));

        if (!dataGraph) {
            expect.unreachable();
        }

        let actual = await store.serializeGraph(dataGraph, 'application/rdf+xml');

        expect(actual).toBeDefined();
        expect(actual.length).toBeGreaterThan(0);
        expect(actual).contains('<rdf:RDF');
    });

    it('can read a graph from a RDF/XML formatted string', async () => {
        const reasoner = new OwlReasoner();
        const store = await createStoreFromXmlFile('src/rdf/tests/vocabularies/cidoc-crm.rdf', reasoner);

        let dataGraph = store.getGraphs().find(g => g.startsWith('file'));

        if (!dataGraph) {
            expect.unreachable();
        }

        let actual = await store.serializeGraph(dataGraph);

        expect(actual).toBeDefined();
        expect(actual.length).toBeGreaterThan(0);
    });

    it('can should preserve the blank node identifiers when adding quads', async () => {
        const reasoner = new OwlReasoner();
        const store = new Store(reasoner);

        const s = RdfDataFactory.blankNode("b1");
        const p = RdfDataFactory.namedNode("http://example.org/p");
        const o = RdfDataFactory.literal("o");

        store.add(store.dataFactory.quad(s, p, o));

        for (const q of store.matchAll(undefined, s, null, null)) {
            expect(q.subject.termType).toEqual("BlankNode");
            expect(q.subject.value).toEqual("b1");
        }
    });

    it('can get a dataset from all graphs', async () => {
        const store = await createStoreFromFile('src/rdf/tests/vocabularies/gist.ttl');
        const dataset = store.getDataset();

        expect(dataset.size).toEqual(store.size);
    });

    it('can get a dataset from specific graphs', async () => {
        const reasoner = new OwlReasoner();
        const store = await createStoreFromFile('src/rdf/tests/vocabularies/gist.ttl', reasoner);
        const graphs = store.getGraphs();
        const dataGraph = graphs.find(g => g.startsWith('file'));

        if (!dataGraph) {
            expect.unreachable();
            return;
        }

        const dataset = store.getDataset(dataGraph, false);
        const dataQuads = Array.from(store.matchAll(dataGraph, null, null, null, false));

        expect(dataset.size).toEqual(dataQuads.length);
        expect(dataset.size).toBeGreaterThan(0);

        // Data graph only (no inferred) should be smaller than the full store.
        expect(dataset.size).toBeLessThan(store.size);
    });

    it('can get a dataset from multiple graphs', async () => {
        const reasoner = new OwlReasoner();
        const store = await createStoreFromFile('src/rdf/tests/vocabularies/gist.ttl', reasoner);
        const graphs = store.getGraphs();

        expect(graphs.length).toEqual(2);

        const dataset = store.getDataset(graphs);

        expect(dataset.size).toEqual(store.size);
    });

    describe('reads without copying', () => {
        const gistFile = 'src/rdf/tests/vocabularies/gist.ttl';

        /**
         * Loads gist with inference and returns the store with its data and inference graph URIs.
         */
        async function createInferredStore() {
            const store = await createStoreFromFile(gistFile, new OwlReasoner());
            const dataGraph = store.getGraphs().find(g => g.startsWith('file'))!;
            const inferenceGraph = store.getGraphs().find(g => !g.startsWith('file'))!;

            return { store, dataGraph, inferenceGraph };
        }

        function countGraph(store: Store, graphUri: string): number {
            return store.countQuads(null, null, null, store.dataFactory.namedNode(graphUri));
        }

        it('never reads through the copying dataset match', async () => {
            const { store, dataGraph } = await createInferredStore();
            const copyingMatch = vi.spyOn((store as any)._ds, 'match');
            const graph = store.dataFactory.namedNode(dataGraph);

            store.getGraphs();
            store.hasGraph(dataGraph);
            Array.from(store.match(null, null, null, graph));
            Array.from(store.matchAll(dataGraph, null, null, null));
            Array.from(store.getDataset(dataGraph));
            await store.serializeGraph(dataGraph);
            store.executeInference(dataGraph);
            store.deleteGraphs([dataGraph], true);

            expect(copyingMatch).not.toHaveBeenCalled();
        });

        it('deletes every quad of a graph', async () => {
            const { store, dataGraph, inferenceGraph } = await createInferredStore();

            store.deleteGraphs([dataGraph]);

            expect(countGraph(store, dataGraph)).toEqual(0);
            expect(store.hasGraph(dataGraph)).toBe(false);
            expect(store.getGraphs()).toEqual([inferenceGraph]);
            expect(store.size).toEqual(countGraph(store, inferenceGraph));
        });

        it('deletes the inference graph with its data graph on request', async () => {
            const { store, dataGraph, inferenceGraph } = await createInferredStore();
            const dataCount = countGraph(store, dataGraph);
            const inferenceCount = countGraph(store, inferenceGraph);

            expect(store.size).toEqual(dataCount + inferenceCount);

            store.deleteGraphs([dataGraph], true);

            expect(store.size).toEqual(0);
            expect(store.getGraphs()).toEqual([]);

            await loadFile(store, gistFile);

            expect(countGraph(store, dataGraph)).toEqual(dataCount);
            expect(countGraph(store, inferenceGraph)).toEqual(inferenceCount);
        });

        it('runs inference idempotently', async () => {
            const { store, dataGraph, inferenceGraph } = await createInferredStore();
            const inferenceCount = countGraph(store, inferenceGraph);

            store.executeInference(dataGraph);

            expect(countGraph(store, inferenceGraph)).toEqual(inferenceCount);
            expect(inferenceCount).toBeGreaterThan(0);
        });

        it('handles the default graph in hasGraph and deleteGraphs', () => {
            const store = new Store();
            const subject = RdfDataFactory.namedNode('http://example.org/a');
            const predicate = RdfDataFactory.namedNode('http://example.org/p');

            store.add(RdfDataFactory.quad(subject, predicate, RdfDataFactory.literal('1')));

            expect(store.hasGraph('')).toBe(true);
            expect(store.hasGraph(RdfDataFactory.defaultGraph())).toBe(true);

            store.deleteGraphs(['']);

            expect(store.size).toEqual(0);
            expect(store.hasGraph('')).toBe(false);
        });
    });

    describe('clear', () => {
        it('removes every quad and keeps the version counters increasing', async () => {
            const store = await createStoreFromFile('src/rdf/tests/vocabularies/gist.ttl', new OwlReasoner());
            const graphs = store.getGraphs();
            const version = store.version;
            const graphVersions = new Map(graphs.map(g => [g, store.getGraphVersion(g)]));

            expect(graphs.length).toEqual(2);

            store.clear();

            expect(store.size).toEqual(0);
            expect(store.countQuads()).toEqual(0);
            expect(store.getGraphs()).toEqual([]);
            expect(store.version).toBeGreaterThan(version);

            for (const graph of graphs) {
                expect(store.getGraphVersion(graph)).toBeGreaterThan(graphVersions.get(graph)!);
            }
        });

        it('bumps the version of an empty store', () => {
            const store = new Store();
            const version = store.version;

            store.clear();

            expect(store.version).toBeGreaterThan(version);
        });

        it('accepts new quads after being cleared', async () => {
            const store = await createStoreFromFile('src/rdf/tests/vocabularies/gist.ttl', new OwlReasoner());
            const size = store.size;

            store.clear();

            await loadFile(store, 'src/rdf/tests/vocabularies/gist.ttl');

            expect(store.size).toEqual(size);
            expect(store.getGraphs().length).toEqual(2);
        });
    });
});
describe("Store inference graphs", () => {
    /**
     * Load gist with the OWL reasoner and return the store with its data and inference graph.
     */
    async function createStoreWithInference(reasoner = new OwlReasoner()) {
        const store = await createStoreFromFile('src/rdf/tests/vocabularies/gist.ttl', reasoner);
        const dataGraph = store.getGraphs().find(g => g.startsWith('file'))!;
        const inferenceGraph = reasoner.targetUriGenerator.getGraphUri(dataGraph);

        return { store, dataGraph, inferenceGraph };
    }

    /**
     * Find a quad that exists in the inference graph only.
     */
    function findInferredOnly(store: Store, dataGraph: string) {
        const { namedNode, quad } = RdfDataFactory;

        return Array.from(store.matchAll(undefined, null, null, null)).find(q =>
            store.isInferred(q) && !store.has(quad(q.subject, q.predicate, q.object, namedNode(dataGraph))))!;
    }

    it('recognises inference graphs and inferred quads', async () => {
        const { store, dataGraph, inferenceGraph } = await createStoreWithInference();

        expect(store.isInferenceGraph(dataGraph)).toBe(false);
        expect(store.isInferenceGraph(inferenceGraph)).toBe(true);
        expect(store.isInferenceGraph(RdfDataFactory.namedNode(inferenceGraph))).toBe(true);

        const quads = Array.from(store.matchAll(undefined, null, null, null));

        expect(quads.some(q => store.isInferred(q))).toBe(true);
        expect(quads.filter(q => !store.isInferred(q)).every(q => q.graph.value === dataGraph)).toBe(true);
    });

    it('leaves the inference graphs out when inferred triples are excluded without graphs', async () => {
        const { store } = await createStoreWithInference();

        const all = Array.from(store.matchAll(undefined, null, null, null));
        const asserted = Array.from(store.matchAll(undefined, null, null, null, false));
        const included = Array.from(store.matchAll(undefined, null, null, null, true));

        expect(asserted.length).toBeGreaterThan(0);
        expect(asserted.length).toBeLessThan(all.length);
        expect(asserted.some(q => store.isInferred(q))).toBe(false);
        expect(included.length).toEqual(all.length);
    });

    it('answers any and first from the asserted triples when inferred triples are excluded', async () => {
        const { store, dataGraph } = await createStoreWithInference();
        const inferred = findInferredOnly(store, dataGraph);

        expect(inferred).toBeDefined();
        expect(store.any(undefined, inferred.subject, inferred.predicate, inferred.object)).toBe(true);
        expect(store.any(undefined, inferred.subject, inferred.predicate, inferred.object, false)).toBe(false);
        expect(store.first(undefined, inferred.subject, inferred.predicate, inferred.object).graph.value).not.toEqual(dataGraph);
        expect(() => store.first(undefined, inferred.subject, inferred.predicate, inferred.object, false)).toThrow();
    });

    it('reads every graph when inferred triples are excluded without a reasoner', async () => {
        const store = await createStoreFromFile('src/rdf/tests/vocabularies/gist.ttl');

        const all = Array.from(store.matchAll(undefined, null, null, null));
        const asserted = Array.from(store.matchAll(undefined, null, null, null, false));

        expect(all.length).toBeGreaterThan(0);
        expect(asserted.length).toEqual(all.length);
        expect(store.isInferenceGraph('urn:mentor:inference:x')).toBe(false);
    });

    it('keeps the RDF/JS match raw', async () => {
        const { store, dataGraph, inferenceGraph } = await createStoreWithInference();

        expect(store.match(null, null, null).size).toEqual(store.size);
        expect(Array.from(store.match(null, null, null)).some(q => store.isInferred(q))).toBe(true);
        expect(store.match(null, null, null, RdfDataFactory.namedNode(dataGraph)).size).toEqual(Array.from(store.matchAll(dataGraph, null, null, null, false)).length);
        expect(store.match(null, null, null, RdfDataFactory.namedNode(inferenceGraph)).size).toBeGreaterThan(0);
    });

    it('excludes the inference graphs the generator of the reasoner names', async () => {
        const generator = {
            getGraphUri: (uri: string | { value: string }) => `${typeof uri === 'string' ? uri : uri.value}?inference`,
            isInferenceGraphUri: (uri: string | { value: string }) => (typeof uri === 'string' ? uri : uri.value).endsWith('?inference')
        };
        const { store, inferenceGraph } = await createStoreWithInference(new OwlReasoner(generator));

        expect(inferenceGraph.endsWith('?inference')).toBe(true);
        expect(store.hasGraph(inferenceGraph)).toBe(true);

        const asserted = Array.from(store.matchAll(undefined, null, null, null, false));

        expect(asserted.length).toBeGreaterThan(0);
        expect(asserted.some(q => q.graph.value === inferenceGraph)).toBe(false);
        expect(Array.from(store.matchAll(undefined, null, null, null)).some(q => q.graph.value === inferenceGraph)).toBe(true);
    });
});

describe("Store layout F", () => {
    const { namedNode, literal, quad, defaultGraph } = RdfDataFactory;

    const GRAPHS = ['workspace:///a.ttl', 'workspace:///b.ttl', 'workspace:///c.ttl', 'workspace:///d.ttl'];

    const PUMP = namedNode('https://example.org/plant#Pump');

    const LABEL = namedNode('http://www.w3.org/2000/01/rdf-schema#label');

    const CLASS = namedNode('http://www.w3.org/2002/07/owl#Class');

    /**
     * A store with the same subject described in several graphs, with their inference graphs.
     */
    function createStore(): Store {
        const store = new Store(new OwlReasoner());

        GRAPHS.forEach((graph, index) => {
            store.loadTurtle(`
                @prefix owl: <http://www.w3.org/2002/07/owl#> .
                @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
                @prefix : <https://example.org/plant#> .

                :Pump a owl:Class ; rdfs:label "Pump ${index}" ; rdfs:subClassOf :Machine${index} .
                :Valve${index} a owl:Class ; rdfs:label "Pump ${index}" .
            `, graph, true);
        });

        return store;
    }

    /**
     * Reads a pattern one graph after the other, as the store did before layout F.
     */
    function readOneByOne(store: Store, graphs: rdfjs.Quad_Graph[], s: rdfjs.Term | null, p: rdfjs.Term | null, o: rdfjs.Term | null): rdfjs.Quad[] {
        return graphs.flatMap(graph => Array.from(store.matchQuads(s, p, o, graph)));
    }

    /**
     * The graph lists to compare: empty, one graph, several in any order, a graph twice, an
     * unknown graph, the default graph, and every graph of the store with the inference graphs.
     * The lists of four graphs or more are read with one lookup across all graphs.
     */
    function getGraphLists(store: Store): rdfjs.Quad_Graph[][] {
        const [a, b, c, d] = GRAPHS.map(graph => namedNode(graph));

        return [
            [],
            [a],
            [c, a],
            [d, b, a, c],
            [a, a, b, c],
            [b, namedNode('workspace:///unknown.ttl'), a, d],
            [defaultGraph(), a, b, c],
            store.getGraphs().map(graph => namedNode(graph)).reverse(),
        ];
    }

    it('keeps its statements in the indexes GSPO, GPOS and SPOG, also after it is cleared', () => {
        const store = createStore();
        const getOrders = () => (store as any)._store.indexesWrapped.map((index: { componentOrder: string[] }) => index.componentOrder.map(c => c[0]).join(''));

        expect(getOrders()).toEqual(['gspo', 'gpos', 'spog']);

        store.clear();

        expect(getOrders()).toEqual(['gspo', 'gpos', 'spog']);
    });

    it('reads every pattern in a list of graphs as reading one graph after the other does, in the same order', () => {
        const store = createStore();

        for (const graphs of getGraphLists(store)) {
            for (const s of [null, PUMP]) {
                for (const p of [null, LABEL]) {
                    for (const o of [null, CLASS, literal('Pump 2')]) {
                        const expected = readOneByOne(store, graphs, s, p, o);

                        expect(Array.from(store.readGraphs(new GraphScope(graphs), s, p, o))).toEqual(expected);
                        expect(store.countGraphs(new GraphScope(graphs), s, p, o)).toBe(expected.length);
                    }
                }
            }
        }
    });

    it('reads a list of graph URIs with and without their inference graphs in the order of the list', () => {
        const store = createStore();
        const reasoner = store.reasoner!;
        const graphs = [GRAPHS[2], GRAPHS[0]];
        const withInferred = graphs.flatMap(graph => [namedNode(graph), namedNode(reasoner.targetUriGenerator.getGraphUri(graph))]);

        expect(Array.from(store.matchAll(graphs, PUMP, null, null))).toEqual(readOneByOne(store, withInferred, PUMP, null, null));
        expect(Array.from(store.matchAll(graphs, PUMP, null, null, false))).toEqual(readOneByOne(store, graphs.map(graph => namedNode(graph)), PUMP, null, null));
        expect(store.first(graphs, PUMP, LABEL, null).object.value).toBe('Pump 2');
    });

    it('counts and iterates a dataset view over a list of graphs as before', () => {
        const store = createStore();
        const view = store.getDataset([GRAPHS[3], GRAPHS[1]], false).match(PUMP);
        const expected = readOneByOne(store, [namedNode(GRAPHS[3]), namedNode(GRAPHS[1])], PUMP, null, null);

        expect(Array.from(view)).toEqual(expected);
        expect(view.size).toBe(expected.length);
        expect(view.has(quad(PUMP, LABEL, literal('Pump 1'), namedNode(GRAPHS[1])))).toBe(true);
        expect(view.has(quad(PUMP, LABEL, literal('Pump 0'), namedNode(GRAPHS[0])))).toBe(false);
    });
});
