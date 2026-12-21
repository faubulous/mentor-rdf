import * as rdfjs from "@rdfjs/types";
import { SH, MINT } from "../../ontologies";
import { QuadIndex } from "../quad-index";
import { IriShape } from "./iri-shape";
import { IriShapeProblem } from "./iri-shape-problem";
import { IriTemplate } from "./iri-template";
import { IriTemplateSyntaxError } from "./iri-template-syntax-error";
import { ValueShape } from "./value-shape";

/**
 * A template in the order of evaluation of a node shape: its IRI, or the value of a property.
 */
type TemplateNode = { readonly kind: 'iri'; readonly shape: IriShape } | { readonly kind: 'value'; readonly shape: ValueShape };

/**
 * Reads the value shapes (`mint:value`, `mint:ValueShape`) of SHACL shape graphs, and finds the
 * templates of a node shape that read each other.
 */
export class ValueShapeReader {
    /**
     * Read the value shapes of a shape graph. Value shapes whose templates read each other, with
     * each other or with the IRI shape of a node shape, are reported and left out.
     * @param statements The statements of the shape graph.
     * @param graph An index of the statements.
     * @param prefixes The namespaces of the prefixes declared where the shapes are written.
     * @param iriShapes The IRI shapes read from the shape graph.
     * @param getTargetClasses Gives the classes a node shape targets.
     * @param problems The problems found, to add to.
     * @returns The value shapes.
     */
    static read(statements: readonly rdfjs.Quad[], graph: QuadIndex, prefixes: Readonly<Record<string, string>>, iriShapes: readonly IriShape[], getTargetClasses: (nodeShape: rdfjs.Term) => string[], problems: IriShapeProblem[]): ValueShape[] {
        const shapes: ValueShape[] = [];

        for (const { propertyShape, valueShapes } of ValueShapeReader._groupValueShapes(statements)) {
            if (valueShapes.length > 1) {
                problems.push({ code: 'InvalidIriShape', focusNode: propertyShape.value, message: 'A property shape links to at most one value shape by mint:value.' });

                continue;
            }

            const shape = ValueShapeReader._readShape(graph, propertyShape, valueShapes[0], prefixes, getTargetClasses, problems);

            if (shape) {
                shapes.push(shape);
            }
        }

        problems.push(...ValueShapeReader._findConflicts(shapes));

        const cyclic = ValueShapeReader._findCycles(shapes, iriShapes, problems);

        return shapes.filter(shape => !cyclic.has(shape));
    }

    /**
     * Group the value shapes by the property shape that links to them.
     * @param statements The statements of the shape graph.
     * @returns The property shapes with their value shapes, in the order they are first linked.
     */
    private static _groupValueShapes(statements: readonly rdfjs.Quad[]): { propertyShape: rdfjs.Term; valueShapes: rdfjs.Term[] }[] {
        const links = new Map<string, { propertyShape: rdfjs.Term; valueShapes: rdfjs.Term[] }>();

        for (const quad of statements) {
            if (quad.predicate.value !== MINT.value) {
                continue;
            }

            const key = QuadIndex.getTermKey(quad.subject);
            const link = links.get(key) ?? { propertyShape: quad.subject, valueShapes: [] };

            link.valueShapes.push(quad.object);
            links.set(key, link);
        }

        return [...links.values()];
    }

    /**
     * Read one value shape.
     * @param graph The statements of the shape graph.
     * @param propertyShape The property shape that links to it.
     * @param valueShape The value shape.
     * @param prefixes The namespaces of the prefixes of the shape graph.
     * @param getTargetClasses Gives the classes a node shape targets.
     * @param problems The problems found, to add to.
     * @returns The shape, or `undefined` when it is not complete, its path cannot be given a value,
     * or its template cannot be parsed.
     */
    private static _readShape(graph: QuadIndex, propertyShape: rdfjs.Term, valueShape: rdfjs.Term, prefixes: Readonly<Record<string, string>>, getTargetClasses: (nodeShape: rdfjs.Term) => string[], problems: IriShapeProblem[]): ValueShape | undefined {
        const focusNode = propertyShape.value;
        const lexicalForms = graph.getObjects(valueShape, MINT.lexicalForm);
        const paths = graph.getObjects(propertyShape, SH.path);

        if (lexicalForms.length !== 1 || lexicalForms[0].termType !== 'Literal') {
            problems.push({ code: 'InvalidIriShape', focusNode, message: 'A value shape needs exactly one mint:lexicalForm, a string.' });

            return undefined;
        }

        if (paths.length !== 1 || paths[0].termType !== 'NamedNode') {
            problems.push({ code: 'InvalidIriTemplate', focusNode, message: 'A value can only be made for a path of one property, not for a sequence, an inverse or an alternative path.' });

            return undefined;
        }

        const targetClassesByNodeShape = new Map(graph.getSubjects(SH.property, propertyShape).map(nodeShape => [nodeShape.value, getTargetClasses(nodeShape)]));

        if ([...targetClassesByNodeShape.values()].every(targets => targets.length === 0)) {
            problems.push({ code: 'InvalidIriShape', focusNode, message: 'The value shape gives no resources a value: no node shape with a sh:targetClass holds its property shape.' });

            return undefined;
        }

        try {
            return new ValueShape({
                id: valueShape.value,
                propertyShape: focusNode,
                targetClassesByNodeShape,
                path: paths[0].value,
                lexicalForm: IriTemplate.parse(lexicalForms[0].value, 'value', prefixes),
                makesIri: graph.getObjects(propertyShape, SH.nodeKind).some(kind => kind.value === SH.IRI),
                datatype: graph.getObjects(propertyShape, SH.datatype).find(datatype => datatype.termType === 'NamedNode')?.value,
                unique: graph.getObjects(valueShape, MINT.unique).some(unique => unique.value === 'true' || unique.value === '1'),
                reportsPending: !graph.getObjects(propertyShape, SH.minCount).some(minCount => Number.parseInt(minCount.value, 10) >= 1),
                language: graph.getObjects(valueShape, MINT.language)[0]?.value
            });
        } catch (error) {
            if (error instanceof IriTemplateSyntaxError) {
                problems.push({ code: 'InvalidIriTemplate', focusNode, message: error.message });

                return undefined;
            }

            throw error;
        }
    }

    /**
     * Find classes for which several value shapes make the value of the same path: their instances
     * get none of them. Each property shape that links to one of those value shapes is reported.
     * @param shapes The value shapes of the shape graph.
     * @returns A problem per property shape and class.
     */
    private static _findConflicts(shapes: readonly ValueShape[]): IriShapeProblem[] {
        const shapesByPathAndClass = new Map<string, ValueShape[]>();

        for (const shape of shapes) {
            for (const targetClass of shape.targetClasses) {
                const key = `${shape.path} ${targetClass}`;

                shapesByPathAndClass.set(key, [...shapesByPathAndClass.get(key) ?? [], shape]);
            }
        }

        const problems: IriShapeProblem[] = [];

        for (const [key, targeting] of shapesByPathAndClass) {
            if (targeting.length < 2) {
                continue;
            }

            const [path, targetClass] = key.split(' ');
            const propertyShapes = targeting.map(shape => `<${shape.propertyShape}>`).join(', ');
            const message = `Several value shapes make <${path}> of the instances of <${targetClass}>: ${propertyShapes}. None of them gives a value.`;

            problems.push(...targeting.map(shape => ({ code: 'ValueShapeConflict' as const, focusNode: shape.propertyShape, message })));
        }

        return problems;
    }

    /**
     * Find the value shapes whose templates read each other within a node shape: a value template
     * reads the value of another path, or the IRI by `{$this}`, and the IRI template reads values.
     * Each node shape with such a cycle is reported once.
     * @param shapes The value shapes of the shape graph.
     * @param iriShapes The IRI shapes of the shape graph.
     * @param problems The problems found, to add to.
     * @returns The value shapes in a cycle.
     */
    private static _findCycles(shapes: readonly ValueShape[], iriShapes: readonly IriShape[], problems: IriShapeProblem[]): Set<ValueShape> {
        const cyclic = new Set<ValueShape>();
        const nodeShapes = new Set(shapes.flatMap(shape => shape.nodeShapes));

        for (const nodeShape of nodeShapes) {
            const iriShape = iriShapes.find(shape => shape.nodeShapes.includes(nodeShape));
            const nodes: TemplateNode[] = shapes.filter(shape => shape.nodeShapes.includes(nodeShape)).map(shape => ({ kind: 'value', shape }));

            if (iriShape) {
                nodes.push({ kind: 'iri', shape: iriShape });
            }

            const inCycle = nodes.filter(node => ValueShapeReader._reaches(node, node, nodes));

            if (inCycle.length === 0) {
                continue;
            }

            const names = inCycle.map(node => node.kind === 'iri' ? 'the IRI' : `<${node.shape.path}>`).join(', ');

            problems.push({ code: 'IriTemplateCycle', focusNode: nodeShape, message: `The templates of the node shape read each other: ${names}. The values are not made or validated.` });

            for (const node of inCycle) {
                if (node.kind === 'value') {
                    cyclic.add(node.shape);
                }
            }
        }

        return cyclic;
    }

    /**
     * Indicate whether a template reads another one, directly or through others.
     * @param from The template that reads.
     * @param to The template that may be read.
     * @param nodes The templates of the node shape.
     * @returns `true` when `from` reads `to`.
     */
    private static _reaches(from: TemplateNode, to: TemplateNode, nodes: readonly TemplateNode[]): boolean {
        const visited = new Set<TemplateNode>();
        const pending = [from];

        while (pending.length > 0) {
            for (const next of ValueShapeReader._getReadTemplates(pending.pop()!, nodes)) {
                if (next === to) {
                    return true;
                }

                if (!visited.has(next)) {
                    visited.add(next);
                    pending.push(next);
                }
            }
        }

        return false;
    }

    /**
     * Get the templates of a node shape that a template reads directly: the values of the paths it
     * reads on the resource, and the IRI for a value template with `{$this}`.
     * @param node The template.
     * @param nodes The templates of the node shape.
     * @returns The templates it reads.
     */
    private static _getReadTemplates(node: TemplateNode, nodes: readonly TemplateNode[]): TemplateNode[] {
        const templates = node.kind === 'iri' ? [node.shape.localPart] : [node.shape.lexicalForm];

        if (node.kind === 'iri' && node.shape.namespace?.kind === 'template') {
            templates.push(node.shape.namespace.template);
        }

        const predicates = new Set(templates.flatMap(template => template.getSubjectPredicates()));
        const readsIri = node.kind === 'value' && node.shape.readsThis;

        return nodes.filter(other => other.kind === 'value' ? predicates.has(other.shape.path) : readsIri);
    }
}
