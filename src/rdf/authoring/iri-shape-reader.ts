import * as rdfjs from "@rdfjs/types";
import { OWL, RDFS, SH, MINT, _MINT } from "../../ontologies";
import { QuadIndex } from "../quad-index";
import { IriShape } from "./iri-shape";
import { IriShapeNamespace } from "./iri-shape-namespace";
import { IriShapeProblem } from "./iri-shape-problem";
import { IriShapeReport } from "./iri-shape-report";
import { IriShapeSet } from "./iri-shape-set";
import { IriTemplateReader } from "./iri-template-reader";
import { ValueShapeReader } from "./value-shape-reader";

/**
 * The terms of the minting vocabulary this version of Mentor knows.
 */
const KNOWN_MINT_TERMS: ReadonlySet<string> = new Set(Object.values(MINT).filter(iri => iri.startsWith(_MINT)));

/**
 * Reads the IRI shapes (`mint:iri`, `mint:IriShape`) and value shapes (`mint:value`,
 * `mint:ValueShape`) of SHACL shape graphs.
 */
export class IriShapeReader {
    /**
     * Read the IRI shapes and value shapes of a shape graph.
     * @param quads The statements of the shape graph.
     * @param prefixes The namespaces of the prefixes declared where the shapes are written; the
     * paths in templates use them.
     * @returns The shapes and the problems found.
     */
    static read(quads: Iterable<rdfjs.Quad>, prefixes: Readonly<Record<string, string>>): IriShapeReport {
        const statements = [...quads];
        const graph = new QuadIndex(statements);
        const problems: IriShapeProblem[] = IriShapeReader._findUnknownTerms(statements);
        const nodeShapesByIriShape = IriShapeReader._groupNodeShapes(statements, problems);
        const shapes: IriShape[] = [];

        for (const { iriShape, nodeShapes } of nodeShapesByIriShape.values()) {
            const shape = IriShapeReader._readShape(graph, iriShape, nodeShapes, prefixes, problems);

            if (shape) {
                shapes.push(shape);
            }
        }

        problems.push(...IriShapeReader._findConflicts(shapes));

        const valueShapes = ValueShapeReader.read(statements, graph, prefixes, shapes, nodeShape => IriShapeReader._getTargetClasses(graph, nodeShape), problems);

        return { shapes: new IriShapeSet(shapes, valueShapes), problems };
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

            problems.push(...nodeShapes.map(focusNode => ({ code: 'IriShapeConflict' as const, focusNode, message })));
        }

        return problems;
    }

    /**
     * Find the terms of the minting vocabulary's namespace that this version of Mentor does not
     * know, in any position of a statement. Each is reported once; the rest of the shapes is read
     * as usual.
     * @param statements The statements of the shape graph.
     * @returns A problem per unknown term.
     */
    private static _findUnknownTerms(statements: readonly rdfjs.Quad[]): IriShapeProblem[] {
        const unknownTerms = new Set<string>();

        for (const quad of statements) {
            for (const term of [quad.subject, quad.predicate, quad.object]) {
                if (term.termType === 'NamedNode' && term.value.startsWith(_MINT) && !KNOWN_MINT_TERMS.has(term.value)) {
                    unknownTerms.add(term.value);
                }
            }
        }

        return [...unknownTerms].map(term => ({
            code: 'UnsupportedShapeFeature',
            focusNode: term,
            message: `<${term}> is not supported by this version of Mentor.`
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
            if (quad.predicate.value !== MINT.iri) {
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
                problems.push({ code: 'InvalidIriShape', focusNode: nodeShape.value, message: 'A node shape links to at most one IRI shape by mint:iri.' });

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
        const localParts = graph.getObjects(iriShape, MINT.localPart);
        const namespaces = graph.getObjects(iriShape, MINT.namespace);

        if (localParts.length !== 1 || localParts[0].termType !== 'Literal') {
            problems.push({ code: 'InvalidIriShape', focusNode, message: 'An IRI shape needs exactly one mint:localPart, a string.' });

            return undefined;
        }

        const invalidNamespace = IriShapeReader._findInvalidNamespace(namespaces);

        if (invalidNamespace) {
            problems.push({ code: 'InvalidIriShape', focusNode, message: invalidNamespace });

            return undefined;
        }

        const targetClassesByNodeShape = new Map(nodeShapes.map(nodeShape => [nodeShape.value, IriShapeReader._getTargetClasses(graph, nodeShape)]));
        const targetClasses = [...targetClassesByNodeShape.values()].flat();

        if (targetClasses.length === 0) {
            problems.push({ code: 'InvalidIriShape', focusNode, message: 'The node shape names no resources: it has no sh:targetClass and is no class itself.' });

            return undefined;
        }

        const namespace = IriShapeReader._readNamespace(namespaces[0], prefixes, focusNode, problems);
        const localPart = IriTemplateReader.read(localParts[0], MINT.localPart, 'localPart', prefixes, focusNode, problems);

        if (namespace === null || !localPart) {
            return undefined;
        }

        return new IriShape({
            id: iriShape.value,
            nodeShapes: nodeShapes.map(nodeShape => nodeShape.value),
            targetClasses: [...new Set(targetClasses)],
            targetClassesByNodeShape,
            namespace,
            localPart,
            language: graph.getObjects(iriShape, MINT.language)[0]?.value
        });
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
     * Find what is wrong with the `mint:namespace` of an IRI shape: more than one, a blank node, or
     * an IRI that is no namespace.
     * @param namespaces The values of `mint:namespace`.
     * @returns A message for the author of the shapes, or `undefined` when the values are valid.
     */
    private static _findInvalidNamespace(namespaces: readonly rdfjs.Term[]): string | undefined {
        if (namespaces.length > 1) {
            return 'An IRI shape has at most one mint:namespace.';
        }

        const namespace = namespaces[0];

        if (namespace === undefined || namespace.termType === 'Literal') {
            return undefined;
        }

        if (namespace.termType !== 'NamedNode') {
            return 'The mint:namespace of an IRI shape is an IRI or a template string.';
        }

        return IriShape.isValidNamespace(namespace.value) ? undefined : `<${namespace.value}> cannot be a namespace: it must be an absolute IRI ending in '#' or '/'.`;
    }

    /**
     * Read the namespace of an IRI shape: an IRI is fixed, a string is a template.
     * @param term The value of `mint:namespace`, if any.
     * @param prefixes The namespaces of the prefixes of the shape graph.
     * @param focusNode The shape a problem is reported for.
     * @param problems The problems found, to add to.
     * @returns The namespace; `undefined` when there is none, `null` when it is a template that
     * cannot be parsed.
     */
    private static _readNamespace(term: rdfjs.Term | undefined, prefixes: Readonly<Record<string, string>>, focusNode: string, problems: IriShapeProblem[]): IriShapeNamespace | undefined | null {
        if (!term) {
            return undefined;
        }

        if (term.termType === 'NamedNode') {
            return { kind: 'fixed', iri: term.value };
        }

        const template = IriTemplateReader.read(term, MINT.namespace, 'namespace', prefixes, focusNode, problems);

        return template ? { kind: 'template', template } : null;
    }
}

