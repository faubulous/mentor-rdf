import * as rdfjs from "@rdfjs/types";
import * as fs from "fs";
import * as path from "path";
import * as url from "url";
import { BLANK_NODE_TOKEN_NAMES, createFileBlankNodeIdGenerator, getBlankNodeIdFromToken, TurtleLexer, TurtleQuadReader } from "@faubulous/mentor-rdf-parsers";
import { Reasoner } from "../reasoners/reasoner";
import { Store } from "../store";

/**
 * Get the URL of a file.
 * @param filePath A file system path.
 * @returns A URL to the file.
 */
export function pathToFileURL(filePath: string): string {
    return url.pathToFileURL(path.resolve(filePath)).href;
}

/**
 * Read the content of a file.
 * @param filePath A file path.
 * @returns The content of the file as a string.
 */
export async function readFile(filePath: string): Promise<string> {
    return new Promise((resolve, reject) => {
        if (!fs.existsSync(filePath)) {
            reject(`File not found: ${filePath}`);
        }

        try {
            const result = fs.readFileSync(filePath).toString();

            resolve(result);
        } catch (error) {
            reject(error);
        }
    });
}

/**
 * Load a Turtle or N3 file into a store.
 * @param store An RDF store.
 * @param filePath Path to a file containing RDF triples in Turtle or N3 format.
 * @param onQuad Callback function that will be called for each parsed triple.
 * @returns A promise that resolves to the URI of the graph that was loaded.
 */
export async function loadFile(store: Store, filePath: string, graphUri?: string, onQuad?: (quad: rdfjs.Quad) => void): Promise<string> {
    const graph = graphUri ?? pathToFileURL(filePath);
    const data = await readFile(filePath);

    if (filePath.endsWith('.nq')) {
        store.loadNQuads(data, graph, true, true, onQuad);
    } else {
        store.loadTurtle(data, graph, true, true, onQuad);
    }

    return graph;
}

/**
 * Get the ids the store gives the blank nodes of a Turtle file loaded into a graph, in the order
 * their tokens are written: the id of the first `[` or `(` comes first.
 * @param filePath Path to a Turtle file.
 * @param graphUri The URI of the graph the file is loaded into.
 * @returns The blank node ids.
 */
export async function getBlankNodeIds(filePath: string, graphUri: string): Promise<string[]> {
    const tokens = new TurtleLexer(createFileBlankNodeIdGenerator(graphUri)).tokenize(await readFile(filePath)).tokens;

    return tokens.filter(token => BLANK_NODE_TOKEN_NAMES.has(token.tokenType.name)).map(token => getBlankNodeIdFromToken(token)!);
}

/**
 * Create a RDF triple store from a string.
 * @param filePath Path to a file containing RDF triples in Turtle or N3 format.
 * @param reasoner A reasoner to be used with the store.
 * @param onQuad Callback function that will be called for each parsed triple.
 * @returns A promise that resolves to an RDF store.
 */
export async function createStoreFromString(filePath: string, reasoner?: Reasoner, onQuad?: (quad: rdfjs.Quad) => void): Promise<Store> {
    const graphUri = pathToFileURL(filePath);
    const data = await readFile(filePath);

    return new Store(reasoner).loadTurtle(data, graphUri, reasoner != null, true, onQuad);
}

/**
* Create a RDF triple store from a file.
* @param path Path to a file containing RDF triples in Turtle or N3 format.
* @param reasoner A reasoner to be used with the store.
* @param onQuad Callback function that will be called for each parsed triple.
* @returns A promise that resolves to an RDF store.
*/
export async function createStoreFromFile(filePath: string, reasoner?: Reasoner, onQuad?: (quad: rdfjs.Quad) => void): Promise<Store> {
    const graphUri = pathToFileURL(filePath);
    const data = await readFile(filePath);
    const store = new Store(reasoner);

    if (filePath.endsWith('.nq')) {
        return store.loadNQuads(data, graphUri, reasoner != null, true, onQuad);
    }

    return store.loadTurtle(data, graphUri, reasoner != null, true, onQuad);
}

/**
* Create a RDF triple store from a file.
* @param path Path to a file containing RDF triples in Turtle or N3 format.
* @param reasoner A reasoner to be used with the store.
* @param onQuad Callback function that will be called for each parsed triple.
* @returns A promise that resolves to an RDF store.
*/
export async function createStoreFromXmlFile(filePath: string, reasoner?: Reasoner, onQuad?: (quad: rdfjs.Quad) => void): Promise<Store> {
    const graphUri = pathToFileURL(filePath);
    const stream = fs.createReadStream(filePath);

    return new Store(reasoner).loadFromXmlStream(stream, graphUri, reasoner != null, true, onQuad);
}
/**
 * The statements of a Turtle text, with the prefixes and the base it declares.
 */
export interface TurtleDocument {
    /**
     * The statements, in the order they are written.
     */
    readonly quads: rdfjs.Quad[];

    /**
     * The namespace IRIs of the declared prefixes, by prefix.
     */
    readonly prefixes: Record<string, string>;

    /**
     * The base IRI, when the text declares one.
     */
    readonly base: string | undefined;
}

/**
 * Read a Turtle text with the reader the store loads documents with, and keep its prefixes and base.
 * @param text The Turtle text.
 * @returns The statements, prefixes and base of the text.
 * @throws When the text has syntax errors.
 */
export function readTurtle(text: string): TurtleDocument {
    const reader = new TurtleQuadReader();
    const quads = reader.read(new TurtleLexer().tokenize(text).tokens);

    return { quads, prefixes: reader.namespaces, base: reader.baseIri };
}

/**
 * Write the Turtle prefix declarations of a set of namespaces.
 * @param prefixes The namespace IRIs by prefix; the empty prefix is written as `:`.
 * @returns One `PREFIX` line per namespace.
 */
export function declarePrefixes(prefixes: Readonly<Record<string, string>>): string {
    return Object.entries(prefixes).map(([prefix, namespace]) => `PREFIX ${prefix}: <${namespace}>\n`).join('');
}
