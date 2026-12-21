import * as rdfjs from "@rdfjs/types";
import { RdfDataFactory } from "../rdf-data-factory";
import { ClassAncestry } from "./class-ancestry";
import { CounterAllocator } from "./counter-allocator";
import { IriGenerationResult } from "./iri-generation-result";
import { IriShape } from "./iri-shape";
import { IriShapeContext } from "./iri-shape-context";
import { IriShapeSet } from "./iri-shape-set";
import { MintedValue } from "./minted-value";
import { MintingGraph } from "./minting-graph";
import { MintingResult } from "./minting-result";
import { ValueGenerationResult } from "./value-generation-result";
import { ValueShape } from "./value-shape";

/**
 * A template to evaluate when a resource is minted: its IRI, or a value it has none of yet.
 */
type MintingStep = { readonly kind: 'iri'; readonly shape: IriShape } | { readonly kind: 'value'; readonly shape: ValueShape };

/**
 * Mints resources: makes the IRI of a resource and the values of its properties that have none yet,
 * in the order the templates read each other. A value is made before the templates that read its
 * property, a value that reads `{$this}` after the IRI, and the IRI after the values it reads.
 * Values the resource has are kept and read as they are.
 */
export class ResourceMinter {
    /**
     * The shapes that name resources and make their values.
     */
    private readonly _shapes: IriShapeSet;

    /**
     * Create a minter.
     * @param shapes The shapes that name resources and make their values.
     */
    constructor(shapes: IriShapeSet) {
        this._shapes = shapes;
    }

    /**
     * Mint a resource: make its IRI and the values of its properties that have none yet. The graph
     * of the context is not changed; the caller writes the result.
     * @param subject The resource, as the document names it now, such as by a provisional IRI.
     * @param context The graph, prefixes, base and class hierarchy the resource is described in.
     * @param allocator Allocates the numbers of counters, over the workspace graph for instance; by
     * default over the graph of the context.
     * @returns The IRI, unless no single IRI shape names the resource, and the values made, each
     * with the reason when it cannot be made.
     */
    mint(subject: rdfjs.Term, context: IriShapeContext, allocator: CounterAllocator = new CounterAllocator([context.graph])): MintingResult {
        const classAncestry = context.classAncestry ?? new ClassAncestry();
        const graph = new MintingGraph(context.graph, subject);
        const mintingContext: IriShapeContext = { ...context, graph, classAncestry };
        const values: MintedValue[] = [];
        let iri: IriGenerationResult | undefined;

        for (const step of ResourceMinter._order(this._getSteps(subject, context, classAncestry))) {
            if (step.kind === 'iri') {
                iri = step.shape.generate(graph.name, mintingContext, pattern => allocator.allocateIriNumber(pattern));

                if (iri.kind === 'iri') {
                    graph.rename(RdfDataFactory.namedNode(iri.iri));
                }

                continue;
            }

            const result = ResourceMinter._generateValue(step.shape, graph, mintingContext, allocator, iri);

            if (result.kind === 'value') {
                graph.addValue(step.shape.path, result.value);
            }

            values.push({ shape: step.shape, result });
        }

        return { iri, values };
    }

    /**
     * Get the templates to evaluate for a resource: the IRI shape that names it, and the value
     * shapes of its properties without a value. Shapes that apply equally make nothing.
     * @param subject The resource.
     * @param context The graph it is described in.
     * @param classAncestry The class hierarchy.
     * @returns The steps, the IRI first, then the values in the order of their paths.
     */
    private _getSteps(subject: rdfjs.Term, context: IriShapeContext, classAncestry: ClassAncestry): MintingStep[] {
        const types = context.graph.getTypes(subject);
        const match = this._shapes.createMatcher(classAncestry)(types);
        const steps: MintingStep[] = match?.kind === 'shape' ? [{ kind: 'iri', shape: match.shape }] : [];

        for (const valueMatch of this._shapes.createValueMatcher(classAncestry)(types)) {
            if (valueMatch.kind === 'shape' && context.graph.getObjects(subject, valueMatch.shape.path).length === 0) {
                steps.push({ kind: 'value', shape: valueMatch.shape });
            }
        }

        return steps;
    }

    /**
     * Put the steps in the order they read each other: each after the steps it reads. Steps that
     * read each other through shapes of different node shapes are evaluated in the order given; the
     * sources they read from each other are then still empty.
     * @param steps The steps.
     * @returns The steps in order.
     */
    private static _order(steps: readonly MintingStep[]): MintingStep[] {
        const ordered: MintingStep[] = [];
        let remaining = [...steps];

        while (remaining.length > 0) {
            const ready = remaining.filter(step => !remaining.some(other => other !== step && ResourceMinter._reads(step, other)));
            const next = ready.length > 0 ? ready : remaining;

            ordered.push(...next);
            remaining = remaining.filter(step => !next.includes(step));
        }

        return ordered;
    }

    /**
     * Indicate whether a step reads what another one makes: a value of its property, or the IRI for
     * a value template with `{$this}`.
     * @param step The step that reads.
     * @param other The step that may be read.
     * @returns `true` when it does.
     */
    private static _reads(step: MintingStep, other: MintingStep): boolean {
        if (other.kind === 'iri') {
            return step.kind === 'value' && step.shape.readsThis;
        }

        const predicates = step.kind === 'iri' ? step.shape.getSubjectPredicates() : step.shape.lexicalForm.getSubjectPredicates();

        return predicates.includes(other.shape.path);
    }

    /**
     * Make a value of the resource. A template with `{$this}` waits for the IRI: it gives no value
     * while the IRI cannot be made, nor for a resource without an IRI.
     * @param shape The value shape.
     * @param graph The statements, with the values made so far and the IRI.
     * @param context The context the templates are evaluated in.
     * @param allocator Allocates the numbers of counters.
     * @param iri The IRI made for the resource, if an IRI shape names it.
     * @returns The value, or why it cannot be made.
     */
    private static _generateValue(shape: ValueShape, graph: MintingGraph, context: IriShapeContext, allocator: CounterAllocator, iri: IriGenerationResult | undefined): ValueGenerationResult {
        if (shape.readsThis && (graph.name.termType !== 'NamedNode' || (iri !== undefined && iri.kind !== 'iri'))) {
            return { kind: 'pending', slot: '$this' };
        }

        return shape.generate(graph.name, context, pattern => allocator.allocateValueNumber(shape.path, pattern));
    }
}
