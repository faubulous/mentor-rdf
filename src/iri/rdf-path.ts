import * as rdfjs from "@rdfjs/types";
import { RDF } from "../ontologies";
import { IriTemplateSyntaxError } from "./iri-template-syntax-error";
import { QuadIndex } from "./quad-index";

/**
 * One step of an RDF path: a predicate, followed forwards or, when inverse, backwards.
 */
export interface RdfPathStep {
    /**
     * The IRI of the predicate.
     */
    readonly predicate: string;

    /**
     * Whether the step goes from the object to the subject (`^p`).
     */
    readonly inverse: boolean;
}

/**
 * A sequence path in the syntax of SPARQL and SHACL property paths: predicates joined by `/`, each
 * of them inverse when it starts with `^`. A predicate is written as a prefixed name, as `<iri>`
 * or as `a` for `rdf:type`. Alternatives and repetition are not supported.
 */
export class RdfPath {
    /**
     * The steps of the path, in order.
     */
    readonly steps: readonly RdfPathStep[];

    /**
     * Create a path.
     * @param steps The steps of the path, in order.
     */
    constructor(steps: readonly RdfPathStep[]) {
        this.steps = steps;
    }

    /**
     * Parse a path.
     * @param text The path, e.g. `^sh:property/sh:targetClass`.
     * @param prefixes The namespaces of the prefixes the path may use, by prefix.
     * @returns The path.
     * @throws {IriTemplateSyntaxError} When the path is empty, a step has no predicate or a prefix is
     * not declared.
     */
    static parse(text: string, prefixes: Readonly<Record<string, string>>): RdfPath {
        const steps = RdfPath._splitSteps(text).map(step => RdfPath._parseStep(step, prefixes));

        return new RdfPath(steps);
    }

    /**
     * Follow the path from a term.
     * @param start The term the path starts at.
     * @param graph The statements the path is followed in.
     * @returns The terms at the end of the path, each once, in the order they were found. Do not
     * change the array: for a path of one step that reaches at most one term, it is the array of
     * the index itself, so that the common case of a slot reading one value allocates nothing.
     */
    evaluate(start: rdfjs.Term, graph: QuadIndex): readonly rdfjs.Term[] {
        if (this.steps.length === 1) {
            const step = this.steps[0];
            const reached = step.inverse ? graph.getSubjects(step.predicate, start) : graph.getObjects(start, step.predicate);

            if (reached.length <= 1) {
                return reached;
            }
        }

        let current: readonly rdfjs.Term[] = [start];

        for (const step of this.steps) {
            const next = new Map<string, rdfjs.Term>();

            for (const term of current) {
                const reached = step.inverse ? graph.getSubjects(step.predicate, term) : graph.getObjects(term, step.predicate);

                for (const value of reached) {
                    next.set(QuadIndex.getTermKey(value), value);
                }
            }

            current = [...next.values()];
        }

        return current;
    }

    /**
     * Split a path into its steps at the `/` that are not inside an `<iri>`.
     * @param text The path.
     * @returns The text of the steps, trimmed.
     */
    private static _splitSteps(text: string): string[] {
        const steps: string[] = [];
        let current = '';
        let inIri = false;

        for (const character of text) {
            if (character === '<') {
                inIri = true;
            } else if (character === '>') {
                inIri = false;
            }

            if (character === '/' && !inIri) {
                steps.push(current.trim());
                current = '';
            } else {
                current += character;
            }
        }

        steps.push(current.trim());

        return steps;
    }

    /**
     * Parse one step of a path.
     * @param text The step, e.g. `^sh:property`.
     * @param prefixes The namespaces of the prefixes, by prefix.
     * @returns The step.
     */
    private static _parseStep(text: string, prefixes: Readonly<Record<string, string>>): RdfPathStep {
        const inverse = text.startsWith('^');
        const name = (inverse ? text.slice(1) : text).trim();

        return { predicate: RdfPath._resolveName(name, prefixes), inverse };
    }

    /**
     * Resolve the name of a predicate to its IRI.
     * @param name The name: `a`, `<iri>` or a prefixed name.
     * @param prefixes The namespaces of the prefixes, by prefix.
     * @returns The IRI.
     */
    private static _resolveName(name: string, prefixes: Readonly<Record<string, string>>): string {
        if (name === 'a') {
            return RDF.type;
        }

        if (name.startsWith('<') && name.endsWith('>') && name.length > 2) {
            return name.slice(1, -1);
        }

        const colon = name.indexOf(':');

        if (colon < 0 || /\s/.test(name)) {
            throw new IriTemplateSyntaxError(name.length > 0 ? `'${name}' is not a predicate: write a prefixed name, <iri> or 'a'.` : 'A step of the path names no predicate.');
        }

        const prefix = name.slice(0, colon);
        const namespace = prefixes[prefix];

        if (namespace === undefined) {
            throw new IriTemplateSyntaxError(`The prefix '${prefix}:' is not declared.`);
        }

        return namespace + name.slice(colon + 1);
    }
}
