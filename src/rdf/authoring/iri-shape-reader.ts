import * as rdfjs from "@rdfjs/types";
import { OWL, RDFS, SH, SHX, _SHX } from "../../ontologies";
import { QuadIndex } from "../quad-index";
import { Uri } from "../uri";
import { IriShape, IriShapeNamespace } from "./iri-shape";
import { IriShapeSet } from "./iri-shape-set";
import { IriTemplate } from "./iri-template";
import { IriTemplateSyntaxError } from "./iri-template-syntax-error";

/**
 * The namespace all versions of the Mentor SHACL extensions share: that of the IRI of the
 * vocabulary without its version, `https://w3id.org/mentor-vscode/shacl/`.
 */
const SHX_NAMESPACE_BASE = Uri.getNamespaceIri(SHX._1_0);

/**
 * The severities of SHACL, which `shx:severity` takes.
 */
const SEVERITIES: readonly string[] = [SH.Violation, SH.Warning, SH.Info];

/**
 * The status code of a problem in the IRI shapes of a shape graph: a template that cannot be
 * parsed, an IRI shape that is not complete, or terms of a version of the extensions this one does
 * not support.
 */
export type IriShapeStatusCode = 'iri-template-invalid' | 'iri-shape-invalid' | 'iri-unsupported';

/**
 * A problem in the IRI shapes of a shape graph.
 */
export interface IriShapeProblem {
    /**
     * What is wrong.
     */
    readonly code: IriShapeStatusCode;

    /**
     * The IRI or blank node label of the resource the problem is about: a node shape, an IRI shape
     * or, for an unsupported version, its namespace.
     */
    readonly focusNode: string;

    /**
     * What is wrong, in a sentence for the author of the shapes.
     */
    readonly message: string;
}

/**
 * The report of reading the IRI shapes of a shape graph: the shapes, and the problems found.
 */
export interface IriShapeReport {
    /**
     * The shapes that could be read.
     */
    readonly shapes: IriShapeSet;

    /**
     * The problems found.
     */
    readonly problems: readonly IriShapeProblem[];
}

/**
 * Reads the IRI shapes (`shx:iri`, `shx:IriShape`) of SHACL shape graphs.
 */
export class IriShapeReader {
    /**
     * Read the IRI shapes of a shape graph.
     * @param quads The statements of the shape graph.
     * @param prefixes The namespaces of the prefixes declared where the shapes are written; the
     * paths in templates use them.
     * @returns The shapes and the problems found.
     */
    static read(quads: Iterable<rdfjs.Quad>, prefixes: Readonly<Record<string, string>>): IriShapeReport {
        const statements = [...quads];
        const graph = new QuadIndex(statements);
        const problems: IriShapeProblem[] = IriShapeReader._findUnsupportedVersions(statements);
        const nodeShapesByIriShape = IriShapeReader._groupNodeShapes(statements, problems);
        const shapes: IriShape[] = [];

        for (const { iriShape, nodeShapes } of nodeShapesByIriShape.values()) {
            const shape = IriShapeReader._readShape(graph, iriShape, nodeShapes, prefixes, problems);

            if (shape) {
                shapes.push(shape);
            }
        }

        return { shapes: new IriShapeSet(shapes), problems };
    }

    /**
     * Find terms of versions of the extensions other than this one.
     * @param statements The statements of the shape graph.
     * @returns A problem per unsupported namespace.
     */
    private static _findUnsupportedVersions(statements: readonly rdfjs.Quad[]): IriShapeProblem[] {
        const namespaces = new Set<string>();

        for (const quad of statements) {
            for (const term of [quad.predicate, quad.object]) {
                if (term.termType === 'NamedNode' && term.value.startsWith(SHX_NAMESPACE_BASE) && !term.value.startsWith(_SHX)) {
                    namespaces.add(term.value.slice(0, term.value.indexOf('#') + 1) || term.value);
                }
            }
        }

        return [...namespaces].map(namespace => ({
            code: 'iri-unsupported',
            focusNode: namespace,
            message: `<${namespace}> is a version of the Mentor SHACL extensions this version of Mentor does not support; its IRI shapes are ignored.`
        }));
    }

    /**
     * Group the node shapes by the IRI shape they link to. A node shape that links to more than one
     * is reported and left out.
     * @param statements The statements of the shape graph.
     * @param problems The problems found, to add to.
     * @returns The node shapes by the key of their IRI shape.
     */
    private static _groupNodeShapes(statements: readonly rdfjs.Quad[], problems: IriShapeProblem[]): Map<string, { iriShape: rdfjs.Term; nodeShapes: rdfjs.Term[] }> {
        const linksByNodeShape = new Map<string, { nodeShape: rdfjs.Term; iriShapes: rdfjs.Term[] }>();

        for (const quad of statements) {
            if (quad.predicate.value !== SHX.iri) {
                continue;
            }

            const key = QuadIndex.getTermKey(quad.subject);
            const links = linksByNodeShape.get(key) ?? { nodeShape: quad.subject, iriShapes: [] };

            links.iriShapes.push(quad.object);
            linksByNodeShape.set(key, links);
        }

        const grouped = new Map<string, { iriShape: rdfjs.Term; nodeShapes: rdfjs.Term[] }>();

        for (const { nodeShape, iriShapes } of linksByNodeShape.values()) {
            if (iriShapes.length > 1) {
                problems.push({ code: 'iri-shape-invalid', focusNode: nodeShape.value, message: 'A node shape links to at most one IRI shape by shx:iri.' });

                continue;
            }

            const key = QuadIndex.getTermKey(iriShapes[0]);
            const group = grouped.get(key) ?? { iriShape: iriShapes[0], nodeShapes: [] };

            group.nodeShapes.push(nodeShape);
            grouped.set(key, group);
        }

        return grouped;
    }

    /**
     * Read one IRI shape.
     * @param graph The statements of the shape graph.
     * @param iriShape The IRI shape.
     * @param nodeShapes The node shapes that link to it.
     * @param prefixes The namespaces of the prefixes of the shape graph.
     * @param problems The problems found, to add to.
     * @returns The shape, or `undefined` when it is not complete or a template cannot be parsed.
     */
    private static _readShape(graph: QuadIndex, iriShape: rdfjs.Term, nodeShapes: readonly rdfjs.Term[], prefixes: Readonly<Record<string, string>>, problems: IriShapeProblem[]): IriShape | undefined {
        const focusNode = nodeShapes[0].value;
        const localParts = graph.getObjects(iriShape, SHX.localPart);
        const namespaces = graph.getObjects(iriShape, SHX.namespace);

        if (localParts.length !== 1 || localParts[0].termType !== 'Literal') {
            problems.push({ code: 'iri-shape-invalid', focusNode, message: 'An IRI shape needs exactly one shx:localPart, a string.' });

            return undefined;
        }

        if (namespaces.length > 1) {
            problems.push({ code: 'iri-shape-invalid', focusNode, message: 'An IRI shape has at most one shx:namespace.' });

            return undefined;
        }

        const targetClasses = nodeShapes.flatMap(nodeShape => IriShapeReader._getTargetClasses(graph, nodeShape));

        if (targetClasses.length === 0) {
            problems.push({ code: 'iri-shape-invalid', focusNode, message: 'The node shape names no resources: it has no sh:targetClass and is no class itself.' });

            return undefined;
        }

        try {
            return new IriShape({
                id: iriShape.value,
                nodeShapes: nodeShapes.map(nodeShape => nodeShape.value),
                targetClasses: [...new Set(targetClasses)],
                namespace: IriShapeReader._getNamespace(namespaces[0], prefixes),
                localPart: IriTemplate.parse(localParts[0].value, 'localPart', prefixes),
                language: graph.getObjects(iriShape, SHX.language)[0]?.value,
                severity: IriShapeReader._getSeverity(graph, iriShape)
            });
        } catch (error) {
            if (error instanceof IriTemplateSyntaxError) {
                problems.push({ code: 'iri-template-invalid', focusNode, message: error.message });

                return undefined;
            }

            throw error;
        }
    }

    /**
     * Get the classes a node shape targets: its `sh:targetClass` values, and itself when it is a
     * class (an implicit class target).
     * @param graph The statements of the shape graph.
     * @param nodeShape The node shape.
     * @returns The IRIs of the classes.
     */
    private static _getTargetClasses(graph: QuadIndex, nodeShape: rdfjs.Term): string[] {
        const targets = graph.getObjects(nodeShape, SH.targetClass).filter(target => target.termType === 'NamedNode').map(target => target.value);
        const types = graph.getTypes(nodeShape);

        if (nodeShape.termType === 'NamedNode' && (types.includes(RDFS.Class) || types.includes(OWL.Class))) {
            targets.push(nodeShape.value);
        }

        return targets;
    }

    /**
     * Get the severity of an IRI shape.
     * @param graph The statements of the shape graph.
     * @param iriShape The IRI shape.
     * @returns The IRI of its `shx:severity` when that is a severity of SHACL, otherwise
     * `undefined`, so that the default applies.
     */
    private static _getSeverity(graph: QuadIndex, iriShape: rdfjs.Term): string | undefined {
        const severity = graph.getObjects(iriShape, SHX.severity)[0]?.value;

        return severity !== undefined && SEVERITIES.includes(severity) ? severity : undefined;
    }

    /**
     * Get the namespace of an IRI shape: an IRI is fixed, a string is a template.
     * @param term The value of `shx:namespace`, if any.
     * @param prefixes The namespaces of the prefixes of the shape graph.
     * @returns The namespace, or `undefined` when there is none.
     */
    private static _getNamespace(term: rdfjs.Term | undefined, prefixes: Readonly<Record<string, string>>): IriShapeNamespace | undefined {
        if (!term) {
            return undefined;
        }

        if (term.termType === 'NamedNode') {
            return { kind: 'fixed', iri: term.value };
        }

        return { kind: 'template', template: IriTemplate.parse(term.value, 'namespace', prefixes) };
    }
}

