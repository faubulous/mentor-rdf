import * as rdfjs from "@rdfjs/types";

/**
 * Read access to the statements of a graph by subject or by object and predicate: what property
 * paths and the validators of `src/rdf/authoring` need. A {@link QuadIndex} implements it over a set
 * of quads held in memory, a {@link DatasetView} over the graphs of a {@link Store}.
 */
export interface IndexedGraph {
    /**
     * Get the objects of the statements with a subject and a predicate.
     * @param subject The subject.
     * @param predicate The IRI of the predicate.
     * @returns The objects. Do not change the array: an index may return its own.
     */
    getObjects(subject: rdfjs.Term, predicate: string): readonly rdfjs.Term[];

    /**
     * Get the subjects of the statements with a predicate and an object.
     * @param predicate The IRI of the predicate.
     * @param object The object.
     * @returns The subjects. Do not change the array: an index may return its own.
     */
    getSubjects(predicate: string, object: rdfjs.Term): readonly rdfjs.Term[];

    /**
     * Get the IRIs of the types a subject is stated to have.
     * @param subject The subject.
     * @returns The IRIs of its `rdf:type` objects that are named nodes.
     */
    getTypes(subject: rdfjs.Term): string[];

    /**
     * Indicate whether a term is the subject of any statement.
     * @param subject The term.
     * @returns `true` when the graph holds a statement about it.
     */
    hasSubject(subject: rdfjs.Term): boolean;

    /**
     * Get the subjects of all statements.
     * @returns The subjects, each once.
     */
    getAllSubjects(): Iterable<rdfjs.Term>;
}
