import * as rdfjs from "@rdfjs/types";
import { RDF } from "../ontologies";
import { IndexedGraph } from "./indexed-graph";
import { PropertyPathStep } from "./property-path-step";
import { PropertyPathSyntaxError } from "./property-path-syntax-error";
import { QuadIndex } from "./quad-index";

/**
 * A property path as in SPARQL and SHACL, limited to sequences: predicates joined by `/`, each of
 * them inverse when it starts with `^`. A predicate is written as a prefixed name, as `<iri>` or as
 * `a` for `rdf:type`. Alternatives and repetition are not supported.
 */
export class PropertyPathEvaluator {
    /**
     * The steps of the path, in order.
     */
    readonly steps: readonly PropertyPathStep[];

    /**
     * Create a path.
     * @param steps The steps of the path, in order.
     */
    constructor(steps: readonly PropertyPathStep[]) {
        this.steps = steps;
    }

    /**
     * Parse a path.
     * @param text The path, e.g. `^sh:property/sh:targetClass`.
     * @param prefixes The namespaces of the prefixes the path may use, by prefix.
     * @returns The path.
     * @throws {PropertyPathSyntaxError} When the path is empty, a step has no predicate or a prefix
     * is not declared.
     */
    static parse(text: string, prefixes: Readonly<Record<string, string>>): PropertyPathEvaluator {
        const steps = PropertyPathEvaluator._splitSteps(text).map(step => PropertyPathEvaluator._parseStep(step.text, step.start, prefixes));

        return new PropertyPathEvaluator(steps);
    }

    /**
     * Get the prefixes of the prefixed names a path uses. The text is read as far as it can be; it
     * need not be a valid path.
     * @param text The path, e.g. `^sh:property/sh:targetClass`.
     * @returns The prefixes, each once, in the order they are first used.
     */
    static getPrefixes(text: string): string[] {
        const prefixes = new Set<string>();

        for (const step of PropertyPathEvaluator._splitSteps(text)) {
            const name = step.text.replace(/^\^\s*/, '');
            const colon = name.indexOf(':');

            if (colon >= 0 && !name.startsWith('<') && !/\s/.test(name)) {
                prefixes.add(name.slice(0, colon));
            }
        }

        return [...prefixes];
    }

    /**
     * Follow the path from a term.
     * @param start The term the path starts at.
     * @param graph The statements the path is followed in.
     * @returns The terms at the end of the path, each once, in the order they were found. Do not
     * change the array: for a path of one step that reaches at most one term, it is the array the
     * graph returned, so that the common case of reading one value allocates nothing.
     */
    evaluate(start: rdfjs.Term, graph: IndexedGraph): readonly rdfjs.Term[] {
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
     * @returns The text of the steps, trimmed, with where each starts in the path.
     */
    private static _splitSteps(text: string): { readonly text: string; readonly start: number }[] {
        const steps: { readonly text: string; readonly start: number }[] = [];
        let start = 0;
        let inIri = false;

        for (let index = 0; index <= text.length; index++) {
            const character = text[index];

            if (character === '<') {
                inIri = true;
            } else if (character === '>') {
                inIri = false;
            }

            if (index === text.length || (character === '/' && !inIri)) {
                steps.push(PropertyPathEvaluator._trim(text.slice(start, index), start));
                start = index + 1;
            }
        }

        return steps;
    }

    /**
     * Trim a piece of text, keeping track of where it starts.
     * @param text The piece.
     * @param start Where the piece starts in the text it is part of.
     * @returns The trimmed piece, with where it starts.
     */
    private static _trim(text: string, start: number): { readonly text: string; readonly start: number } {
        const trimmed = text.trimStart();

        return { text: trimmed.trimEnd(), start: start + text.length - trimmed.length };
    }

    /**
     * Parse one step of a path.
     * @param text The step, e.g. `^sh:property`, trimmed.
     * @param start Where the step starts in the path.
     * @param prefixes The namespaces of the prefixes, by prefix.
     * @returns The step.
     * @throws {PropertyPathSyntaxError} When the step names no predicate or uses a prefix that is
     * not declared.
     */
    private static _parseStep(text: string, start: number, prefixes: Readonly<Record<string, string>>): PropertyPathStep {
        const inverse = text.startsWith('^');
        const name = inverse ? PropertyPathEvaluator._trim(text.slice(1), start + 1) : { text, start };

        return { predicate: PropertyPathEvaluator._getPredicateIri(name.text, name.start, prefixes), inverse };
    }

    /**
     * Resolve the name of a predicate to its IRI.
     * @param name The name: `a`, `<iri>` or a prefixed name.
     * @param start Where the name starts in the path.
     * @param prefixes The namespaces of the prefixes, by prefix.
     * @returns The IRI.
     * @throws {PropertyPathSyntaxError} When the name is no predicate, at the name, or its prefix is
     * not declared, at the prefix.
     */
    private static _getPredicateIri(name: string, start: number, prefixes: Readonly<Record<string, string>>): string {
        if (name === 'a') {
            return RDF.type;
        }

        if (name.startsWith('<') && name.endsWith('>') && name.length > 2) {
            return name.slice(1, -1);
        }

        const colon = name.indexOf(':');

        if (colon < 0 || /\s/.test(name)) {
            throw new PropertyPathSyntaxError(name.length > 0 ? `'${name}' is not a predicate: write a prefixed name, <iri> or 'a'.` : 'A step of the path names no predicate.', start, start + name.length);
        }

        const prefix = name.slice(0, colon);
        const namespace = prefixes[prefix];

        if (namespace === undefined) {
            throw new PropertyPathSyntaxError(`The prefix '${prefix}:' is not declared.`, start, start + colon + 1);
        }

        return namespace + name.slice(colon + 1);
    }
}
