import * as fs from 'fs';
import * as rdfjs from '@rdfjs/types';
import { Store } from '../src/rdf/store';
import { RdfDataFactory } from '../src/rdf/rdf-data-factory';

/**
 * A synthetic workspace for measurements: the statements of some vocabularies, split by subject
 * into many graphs, as if each vocabulary were written as many files. Each statement is in exactly
 * one graph, as the measurements of ADR-0013 assume.
 */
export class WorkspaceCorpus {
    /**
     * @param graphs The graph URIs, in the order they were created.
     * @param quadsByGraph The statements of each graph.
     */
    private constructor(
        readonly graphs: readonly string[],
        readonly quadsByGraph: ReadonlyMap<string, readonly rdfjs.Quad[]>
    ) { }

    /**
     * The number of statements of the workspace.
     */
    get size(): number {
        let size = 0;

        for (const quads of this.quadsByGraph.values()) {
            size += quads.length;
        }

        return size;
    }

    /**
     * Reads vocabularies and splits each into graphs by a hash of the subject, giving each
     * vocabulary a share of the graphs by its number of statements.
     * @param files The paths of Turtle files.
     * @param graphCount The number of graphs to split all statements into, roughly.
     */
    static load(files: readonly string[], graphCount: number): WorkspaceCorpus {
        const vocabularies = files.map(file => WorkspaceCorpus._parse(file));
        const total = vocabularies.reduce((sum, quads) => sum + quads.length, 0);
        const quadsByGraph = new Map<string, rdfjs.Quad[]>();

        vocabularies.forEach((quads, index) => {
            const parts = Math.max(1, Math.round(graphCount * quads.length / total));

            for (const quad of quads) {
                const graph = `workspace:///vocabulary-${index}/part-${WorkspaceCorpus._hash(quad.subject.value) % parts}.ttl`;
                const graphQuads = quadsByGraph.get(graph) ?? [];

                graphQuads.push(RdfDataFactory.quad(quad.subject, quad.predicate, quad.object, RdfDataFactory.namedNode(graph)));
                quadsByGraph.set(graph, graphQuads);
            }
        });

        return new WorkspaceCorpus([...quadsByGraph.keys()], quadsByGraph);
    }

    /**
     * Reads the statements of a Turtle file.
     * @param file The path of the file.
     */
    private static _parse(file: string): rdfjs.Quad[] {
        const store = new Store();
        const graph = 'urn:corpus';

        store.loadTurtle(fs.readFileSync(file, 'utf8'), graph, false);

        return Array.from(store.matchQuads(null, null, null, RdfDataFactory.namedNode(graph)));
    }

    /**
     * A stable hash of a string (FNV-1a).
     * @param text The string.
     */
    private static _hash(text: string): number {
        let hash = 0x811c9dc5;

        for (let i = 0; i < text.length; i++) {
            hash ^= text.charCodeAt(i);
            hash = Math.imul(hash, 0x01000193) >>> 0;
        }

        return hash;
    }
}
