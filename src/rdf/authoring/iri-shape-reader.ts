import * as rdfjs from "@rdfjs/types";
import { OWL, RDFS, SH, SHX, _SHX } from "../../ontologies";
import { QuadIndex } from "../quad-index";
import { Uri } from "../uri";
import { IriShape } from "./iri-shape";
import { IriShapeNamespace } from "./iri-shape-namespace";
import { IriShapeProblem } from "./iri-shape-problem";
import { IriShapeReport } from "./iri-shape-report";
import { IriShapeSet } from "./iri-shape-set";
import { IriTemplate } from "./iri-template";
import { IriTemplateSyntaxError } from "./iri-template-syntax-error";

/**
 * The namespace all versions of the Mentor SHACL extensions share: that of the IRI of the
 * vocabulary without its version, `https://w3id.org/mentor-vscode/shacl/`.
 */
const SHX_NAMESPACE_BASE = Uri.getNamespaceIri(SHX._1_0);

/**
 * The version of the extensions this reader supports, major and minor: `1.0`.
 */
const SHX_VERSION = _SHX.slice(SHX_NAMESPACE_BASE.length, -1);

/**
 * The version in the part of an IRI of the extensions after {@link SHX_NAMESPACE_BASE}: the major
 * and minor version of a term (`1.0#iri`), the vocabulary (`1.0`) or its version IRI (`1.0.0`).
 */
const SHX_VERSIONED_IRI = /^(\d+\.\d+)(?:\.\d+)?(?:#.*)?$/;

/**
 * The severities of SHACL, which `shx:severity` takes.
 */
const SEVERITIES: readonly string[] = [SH.Violation, SH.Warning, SH.Info];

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

        problems.push(...IriShapeReader._findConflicts(shapes));

        return { shapes: new IriShapeSet(shapes), problems };
    }

    /**
     * Find classes that several IRI shapes target: their instances match none of them. Each node
     * shape that links to one of those IRI shapes is reported.
     * @param shapes The IRI shapes of the shape graph.
     * @returns A problem per node shape and class.
     */
    private static _findConflicts(shapes: readonly IriShape[]): IriShapeProblem[] {
        const shapesByClass = new Map<string, IriShape[]>();

        for (const shape of shapes) {
            for (const targetClass of shape.targetClasses) {
                shapesByClass.set(targetClass, [...shapesByClass.get(targetClass) ?? [], shape]);
            }
        }

        const problems: IriShapeProblem[] = [];

        for (const [targetClass, targeting] of shapesByClass) {
            if (targeting.length < 2) {
                continue;
            }

            const nodeShapes = targeting.flatMap(shape => shape.nodeShapes);
            const message = `Several IRI shapes target <${targetClass}>: ${nodeShapes.map(nodeShape => `<${nodeShape}>`).join(', ')}. Its instances are not validated.`;

            problems.push(...nodeShapes.map(focusNode => ({ code: 'iri-shape-conflict' as const, focusNode, message })));
        }

        return problems;
    }

    /**
     * Find terms of versions of the extensions other than this one, and imports of such versions.
     * The vocabulary of this version, and its version IRI, are supported.
     * @param statements The statements of the shape graph.
     * @returns A problem per unsupported namespace.
     */
    private static _findUnsupportedVersions(statements: readonly rdfjs.Quad[]): IriShapeProblem[] {
        const namespaces = new Set<string>();

        for (const quad of statements) {
            for (const term of [quad.predicate, quad.object]) {
                const version = term.termType === 'NamedNode' ? IriShapeReader._getVersion(term.value) : undefined;

                if (version !== undefined && version !== SHX_VERSION) {
                    namespaces.add(`${SHX_NAMESPACE_BASE}${version}#`);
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
     * Get the version of the extensions an IRI belongs to.
     * @param iri The IRI.
     * @returns The major and minor version, or `undefined` when the IRI is not one of the extensions.
     */
    private static _getVersion(iri: string): string | undefined {
        if (!iri.startsWith(SHX_NAMESPACE_BASE)) {
            return undefined;
        }

        return SHX_VERSIONED_IRI.exec(iri.slice(SHX_NAMESPACE_BASE.length))?.[1];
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

        const invalidNamespace = IriShapeReader._findInvalidNamespace(namespaces);

        if (invalidNamespace) {
            problems.push({ code: 'iri-shape-invalid', focusNode, message: invalidNamespace });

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
                severity: IriShapeReader._getSeverity(graph, iriShape, focusNode, problems)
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
     * Find what is wrong with the `shx:namespace` of an IRI shape: more than one, a blank node, or
     * an IRI that is no namespace.
     * @param namespaces The values of `shx:namespace`.
     * @returns A message for the author of the shapes, or `undefined` when the values are valid.
     */
    private static _findInvalidNamespace(namespaces: readonly rdfjs.Term[]): string | undefined {
        if (namespaces.length > 1) {
            return 'An IRI shape has at most one shx:namespace.';
        }

        const namespace = namespaces[0];

        if (namespace === undefined || namespace.termType === 'Literal') {
            return undefined;
        }

        if (namespace.termType !== 'NamedNode') {
            return 'The shx:namespace of an IRI shape is an IRI or a template string.';
        }

        return IriShape.isValidNamespace(namespace.value) ? undefined : `<${namespace.value}> cannot be a namespace: it must be an absolute IRI ending in '#' or '/'.`;
    }

    /**
     * Get the severity of an IRI shape. A value that is not a severity of SHACL is reported, and the
     * default applies.
     * @param graph The statements of the shape graph.
     * @param iriShape The IRI shape.
     * @param focusNode The node shape problems are reported on.
     * @param problems The problems found, to add to.
     * @returns The IRI of its `shx:severity`, or `undefined` when it has none or an invalid one, so
     * that the default applies.
     */
    private static _getSeverity(graph: QuadIndex, iriShape: rdfjs.Term, focusNode: string, problems: IriShapeProblem[]): string | undefined {
        const severities = graph.getObjects(iriShape, SHX.severity);

        if (severities.length === 0) {
            return undefined;
        }

        if (severities.length === 1 && severities[0].termType === 'NamedNode' && SEVERITIES.includes(severities[0].value)) {
            return severities[0].value;
        }

        problems.push({ code: 'iri-shape-invalid', focusNode, message: 'An IRI shape has at most one shx:severity: sh:Violation, sh:Warning or sh:Info. sh:Warning applies.' });

        return undefined;
    }

    /**
     * Get the namespace of an IRI shape: an IRI is fixed, a string is a template.
     * @param term The value of `shx:namespace`, if any.
     * @param prefixes The namespaces of the prefixes of the shape graph.
     * @returns The namespace, or `undefined` when there is none.
     * @throws {IriTemplateSyntaxError} When the namespace is a template that cannot be parsed.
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

