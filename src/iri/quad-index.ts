import * as rdfjs from "@rdfjs/types";
import { RDF } from "../ontologies";

/**
 * An index over a set of quads that finds the objects of a subject and the subjects of an object
 * by a predicate in constant time. Quads that are equal are counted once.
 */
export class QuadIndex {
    /**
     * The objects by the key of their subject and the IRI of the predicate.
     */
    private readonly _objects = new Map<string, Map<string, rdfjs.Term[]>>();

    /**
     * The subjects by the key of their object and the IRI of the predicate.
     */
    private readonly _subjects = new Map<string, Map<string, rdfjs.Term[]>>();

    /**
     * The subjects by their key, in the order they were first added.
     */
    private readonly _subjectTerms = new Map<string, rdfjs.Term>();

    /**
     * The keys of the statements added, so that equal quads are counted once.
     */
    private readonly _seen = new Set<string>();

    /**
     * Create an index over quads.
     * @param quads The quads; the graph they are in is ignored.
     */
    constructor(quads: Iterable<rdfjs.Quad>) {
        for (const quad of quads) {
            this._add(quad);
        }
    }

    /**
     * Get the objects of the statements with a subject and a predicate.
     * @param subject The subject.
     * @param predicate The IRI of the predicate.
     * @returns The objects, in the order they were added.
     */
    getObjects(subject: rdfjs.Term, predicate: string): readonly rdfjs.Term[] {
        return this._objects.get(QuadIndex.getTermKey(subject))?.get(predicate) ?? [];
    }

    /**
     * Get the subjects of the statements with a predicate and an object.
     * @param predicate The IRI of the predicate.
     * @param object The object.
     * @returns The subjects, in the order they were added.
     */
    getSubjects(predicate: string, object: rdfjs.Term): readonly rdfjs.Term[] {
        return this._subjects.get(QuadIndex.getTermKey(object))?.get(predicate) ?? [];
    }

    /**
     * Get the IRIs of the types a subject is stated to have.
     * @param subject The subject.
     * @returns The IRIs of its `rdf:type` objects that are named nodes.
     */
    getTypes(subject: rdfjs.Term): string[] {
        return this.getObjects(subject, RDF.type).filter(type => type.termType === 'NamedNode').map(type => type.value);
    }

    /**
     * Indicate whether a term is the subject of any statement.
     * @param subject The term.
     * @returns `true` when the index holds a statement about it.
     */
    hasSubject(subject: rdfjs.Term): boolean {
        return this._objects.has(QuadIndex.getTermKey(subject));
    }

    /**
     * Get the subjects of all statements.
     * @returns The subjects, each once, in the order they were first added.
     */
    getAllSubjects(): IterableIterator<rdfjs.Term> {
        return this._subjectTerms.values();
    }

    /**
     * Get a key that identifies a term by its type and value, and for a literal also by its
     * language and datatype.
     * @param term The term.
     * @returns The key.
     */
    static getTermKey(term: rdfjs.Term): string {
        switch (term.termType) {
            case 'NamedNode':
                return `<${term.value}>`;
            case 'BlankNode':
                return `_:${term.value}`;
            case 'Literal':
                return `"${term.value}"@${term.language}^^${term.datatype.value}`;
            default:
                return `${term.termType}:${term.value}`;
        }
    }

    /**
     * Add a quad to the index unless an equal one was added before.
     * @param quad The quad.
     */
    private _add(quad: rdfjs.Quad): void {
        const subjectKey = QuadIndex.getTermKey(quad.subject);
        const objectKey = QuadIndex.getTermKey(quad.object);
        const key = `${subjectKey} <${quad.predicate.value}> ${objectKey}`;

        if (this._seen.has(key)) {
            return;
        }

        this._seen.add(key);

        if (!this._subjectTerms.has(subjectKey)) {
            this._subjectTerms.set(subjectKey, quad.subject);
        }

        QuadIndex._push(this._objects, subjectKey, quad.predicate.value, quad.object);
        QuadIndex._push(this._subjects, objectKey, quad.predicate.value, quad.subject);
    }

    /**
     * Append a term to the list of a key and a predicate in a two-level map.
     * @param map The map.
     * @param key The key of the first level.
     * @param predicate The key of the second level.
     * @param term The term to append.
     */
    private static _push(map: Map<string, Map<string, rdfjs.Term[]>>, key: string, predicate: string, term: rdfjs.Term): void {
        let predicates = map.get(key);

        if (!predicates) {
            predicates = new Map();
            map.set(key, predicates);
        }

        const terms = predicates.get(predicate);

        if (terms) {
            terms.push(term);
        } else {
            predicates.set(predicate, [term]);
        }
    }
}
