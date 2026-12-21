import * as rdfjs from "@rdfjs/types";
import { _OWL, _RDF, _RDFS, _SH, _MINT, _SKOS, _XSD } from "../../../ontologies";
import { QuadIndex } from "../../quad-index";
import { declarePrefixes, readTurtle } from "../../tests/helpers";
import { IriShape } from "../iri-shape";
import { IriShapeContext } from "../iri-shape-context";
import { IriShapeNamespace } from "../iri-shape-namespace";
import { IriShapeReader } from "../iri-shape-reader";
import { IriShapeReport } from "../iri-shape-report";
import { IriTemplate } from "../iri-template";
import { IriValidationResult } from "../iri-validation-result";

/**
 * The namespace of the resources of the test documents, their empty prefix.
 */
export const PLANT_NAMESPACE = 'https://example.org/plant#';

/**
 * The namespace of the shapes of the test shape graphs, their empty prefix.
 */
export const SHAPES_NAMESPACE = 'https://example.org/shapes#';

/**
 * The namespace IRIs of the vocabularies the tests use, by prefix.
 */
export const PREFIXES: Readonly<Record<string, string>> = { owl: _OWL, rdf: _RDF, rdfs: _RDFS, skos: _SKOS, sh: _SH, mint: _MINT, xsd: _XSD };

/**
 * The prefixes the shape graphs of the tests start with.
 */
export const SHAPE_PREFIXES = declarePrefixes({ ...PREFIXES, '': SHAPES_NAMESPACE });

/**
 * The prefixes the documents of the tests start with.
 */
export const DOCUMENT_PREFIXES = declarePrefixes({ ...PREFIXES, '': PLANT_NAMESPACE });

/**
 * Read a Turtle text into the context IRI shapes are validated in.
 * @param text The Turtle text.
 * @returns The context, with the statements its graph was indexed from.
 * @throws When the text has syntax errors.
 */
export function parseTurtle(text: string): IriShapeContext & { readonly graph: QuadIndex; readonly quads: rdfjs.Quad[] } {
    const document = readTurtle(text);

    return { ...document, graph: new QuadIndex(document.quads) };
}

/**
 * Read the IRI shapes of a shape graph written in Turtle.
 * @param text The Turtle text of the shape graph.
 * @returns The shapes and the problems found.
 * @throws When the text has syntax errors.
 */
export function readShapes(text: string): IriShapeReport {
    const document = readTurtle(text);

    return IriShapeReader.read(document.quads, document.prefixes);
}

/**
 * Create an IRI shape whose templates use the test prefixes.
 * @param localPart The template of the local part.
 * @param options The id of the shape, its target classes, and its namespace: an IRI, a template in
 * a string, or none.
 * @returns The shape.
 * @throws {IriTemplateSyntaxError} When a template cannot be parsed.
 */
export function createShape(localPart: string, options: { id?: string; targetClasses?: string[]; namespace?: { iri: string } | string } = {}): IriShape {
    const id = options.id ?? '_:shape';

    return new IriShape({
        id,
        nodeShapes: [id],
        targetClasses: options.targetClasses ?? [],
        namespace: createNamespace(options.namespace),
        localPart: IriTemplate.parse(localPart, 'localPart', PREFIXES)
    });
}

/**
 * Create the namespace of an IRI shape.
 * @param namespace An IRI, a template in a string, or none.
 * @returns The namespace.
 * @throws {IriTemplateSyntaxError} When the template cannot be parsed.
 */
function createNamespace(namespace: { iri: string } | string | undefined): IriShapeNamespace | undefined {
    if (typeof namespace === 'string') {
        return { kind: 'template', template: IriTemplate.parse(namespace, 'namespace', PREFIXES) };
    }

    return namespace ? { kind: 'fixed', iri: namespace.iri } : undefined;
}

/**
 * Describe a validation result in short: its code, focus node, expected IRI or value and severity,
 * with the test namespace written as `:`, SHACL as `sh:` and an expected literal in quotes.
 * @param result The result.
 * @returns The description; `-` stands for a missing focus node or expected IRI or value.
 */
export function describeResult(result: IriValidationResult): string {
    const compact = (iri?: string) => iri?.replace(PLANT_NAMESPACE, ':') ?? '-';
    const expectedValue = result.expectedValue?.termType === 'Literal' ? `"${result.expectedValue.value}"` : result.expectedValue?.value;

    return `${result.code} ${compact(result.focusNode?.value)} ${compact(result.expected ?? expectedValue)} ${result.severity.replace(_SH, 'sh:')}`;
}
