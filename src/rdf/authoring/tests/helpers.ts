import * as rdfjs from "@rdfjs/types";
import { TurtleLexer, TurtleQuadReader } from "@faubulous/mentor-rdf-parsers";
import { QuadIndex } from "../../quad-index";
import { IriDocument } from "../iri-shape";
import { IriShapeReader, IriShapeReport } from "../iri-shape-reader";

/**
 * Read a Turtle text with the reader the store loads documents with, and keep its prefixes and base.
 * @param text The Turtle text.
 * @returns The document for IRI shapes, with the statements it was indexed from.
 * @throws When the text has syntax errors.
 */
export function parseTurtle(text: string): IriDocument & { readonly graph: QuadIndex; readonly quads: rdfjs.Quad[] } {
    const reader = new TurtleQuadReader();
    const quads = reader.read(new TurtleLexer().tokenize(text).tokens);

    return { quads, prefixes: reader.namespaces, base: reader.baseIri, graph: new QuadIndex(quads) };
}

/**
 * Read the IRI shapes of a shape graph written in Turtle.
 * @param text The Turtle text of the shape graph.
 * @returns The shapes and the problems found.
 */
export function readShapes(text: string): IriShapeReport {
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
