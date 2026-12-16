/**
 * One step of a property path: a predicate, followed forwards or, when inverse, backwards.
 */
export interface PropertyPathStep {
    /**
     * The IRI of the predicate.
     */
    readonly predicate: string;

    /**
     * Whether the step goes from the object to the subject (`^p`).
     */
    readonly inverse: boolean;
}
