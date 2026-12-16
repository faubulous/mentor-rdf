import * as rdfjs from "@rdfjs/types";
import { TurtleLexer, TurtleParser, TurtleReader } from "@faubulous/mentor-rdf-parsers";
import { IriDocument } from "../iri-shape";
import { IriShapeReader, IriShapeReading } from "../iri-shape-reader";
import { QuadIndex } from "../quad-index";

/**
 * A Turtle text parsed for the tests: its statements, prefixes and base.
 */
export interface ParsedTurtle extends IriDocument {
    /**
     * The statements.
     */
    readonly quads: rdfjs.Quad[];
}

/**
 * Parse a Turtle text into its statements, its prefixes and its base.
 * @param text The Turtle text.
 * @returns The parsed text, which is also a document for IRI shapes.
 * @throws When the text has syntax errors.
 */
export function parseTurtle(text: string): ParsedTurtle {
    const lexed = new TurtleLexer().tokenize(text);
    const cst = new TurtleParser().parse(lexed.tokens);
    const quads = new TurtleReader().visit(cst) as rdfjs.Quad[];
    const prefixes: Record<string, string> = {};

    for (const match of text.matchAll(/(?:@prefix|PREFIX)\s+([\w-]*):\s*<([^>]*)>/gi)) {
        prefixes[match[1]] = match[2];
    }

    const base = /(?:@base|BASE)\s+<([^>]*)>/i.exec(text)?.[1];

    return { quads, prefixes, base, graph: new QuadIndex(quads) };
}

/**
 * Read the IRI shapes of a shape graph written in Turtle.
 * @param text The Turtle text of the shape graph.
 * @returns The shapes and the problems found.
 */
export function readShapes(text: string): IriShapeReading {
    const parsed = parseTurtle(text);

    return IriShapeReader.read(parsed.quads, parsed.prefixes);
}

/**
 * The prefixes the shape graphs of the tests start with.
 */
export const SHAPE_PREFIXES = `
PREFIX shx: <https://w3id.org/mentor-vscode/shacl/1.0#>
PREFIX owl: <http://www.w3.org/2002/07/owl#>
PREFIX rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX skos: <http://www.w3.org/2004/02/skos/core#>
PREFIX sh: <http://www.w3.org/ns/shacl#>
PREFIX : <https://example.org/shapes#>
`;
