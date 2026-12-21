import { IndexedGraph } from "../indexed-graph";
import { IriTemplate } from "./iri-template";

/**
 * Allocates the numbers of the `{counter}` slots of templates over the graphs resources are minted
 * in, such as the workspace graph: a counter gets one more than the highest number its template has
 * used in them, and each number is allocated once, so that the resources minted in one run get
 * numbers of their own. Gaps are not filled, and the IRIs and values of deprecated resources count
 * like all others. Create one per run: it reads the graphs once and does not notice when they
 * change.
 */
export class CounterAllocator {
    /**
     * The graphs the numbers are counted in.
     */
    private readonly _graphs: readonly IndexedGraph[];

    /**
     * The IRIs of the subjects of the graphs, once they are read.
     */
    private _subjectIris: string[] | undefined;

    /**
     * The texts of the values of each predicate read so far, by predicate.
     */
    private readonly _valuesByPredicate = new Map<string, string[]>();

    /**
     * The highest number allocated so far, by counter.
     */
    private readonly _highestNumbers = new Map<string, number>();

    /**
     * Create the allocator of a run.
     * @param graphs The graphs the numbers are counted in, such as the workspace graph and the
     * graph of the document a resource is minted in.
     */
    constructor(graphs: readonly IndexedGraph[]) {
        this._graphs = graphs;
    }

    /**
     * Allocate the next number of a counter in a local part template: one more than the highest
     * number of the IRIs the pattern matches, or than the last number allocated for it. Pass it to
     * {@link IriShape.generate}.
     * @param pattern The pattern of the IRIs of the template, whose first group is the number; it
     * starts with the namespace, so that the IRIs are counted within it.
     * @returns The number.
     */
    allocateIriNumber(pattern: RegExp): number {
        return this._allocateNumber(`<> ${pattern.source}`, pattern, () => this._getSubjectIris());
    }

    /**
     * Allocate the next number of a counter in a value template: one more than the highest number
     * of the values of the property the pattern matches, or than the last number allocated for it.
     * Pass it to {@link ValueShape.generate}.
     * @param predicate The IRI of the property.
     * @param pattern The pattern of the values of the template, whose first group is the number.
     * @returns The number.
     */
    allocateValueNumber(predicate: string, pattern: RegExp): number {
        return this._allocateNumber(`<${predicate}> ${pattern.source}`, pattern, () => this._getValues(predicate));
    }

    /**
     * Allocate the next number of a counter.
     * @param key The key of the counter.
     * @param pattern The pattern of the texts it numbered, whose first group is the number.
     * @param getTexts Gives the texts to count when no number has been allocated for it yet.
     * @returns The number.
     */
    private _allocateNumber(key: string, pattern: RegExp, getTexts: () => Iterable<string>): number {
        const next = (this._highestNumbers.get(key) ?? IriTemplate.getNextNumber(getTexts(), pattern) - 1) + 1;

        this._highestNumbers.set(key, next);

        return next;
    }

    /**
     * Get the IRIs of the subjects of the graphs, read once.
     * @returns The IRIs.
     */
    private _getSubjectIris(): string[] {
        if (!this._subjectIris) {
            this._subjectIris = [];

            for (const graph of this._graphs) {
                for (const subject of graph.getAllSubjects()) {
                    if (subject.termType === 'NamedNode') {
                        this._subjectIris.push(subject.value);
                    }
                }
            }
        }

        return this._subjectIris;
    }

    /**
     * Get the texts of the values of a predicate in the graphs, read once per predicate.
     * @param predicate The IRI of the predicate.
     * @returns The lexical forms of the literals and the IRIs.
     */
    private _getValues(predicate: string): string[] {
        let values = this._valuesByPredicate.get(predicate);

        if (!values) {
            values = [];

            for (const graph of this._graphs) {
                for (const subject of graph.getAllSubjects()) {
                    values.push(...graph.getObjects(subject, predicate).map(value => value.value));
                }
            }

            this._valuesByPredicate.set(predicate, values);
        }

        return values;
    }
}
