import * as rdfjs from "@rdfjs/types";
import { RDF } from "../ontologies";
import { IndexedGraph } from "./indexed-graph";

/**
 * The result of a lookup that finds nothing; one array for all lookups.
 */
const NONE: readonly never[] = Object.freeze([]);

/**
 * The statements about one subject in a {@link QuadIndex}.
 */
interface SubjectEntry {
    /**
     * The subject.
     */
    readonly term: rdfjs.Term;

    /**
     * Its objects by the IRI of the predicate.
     */
    readonly objects: Map<string, rdfjs.Term[]>;
}

/**
 * An index over a set of quads held in memory, such as the statements of one document, that finds
 * the objects of a subject and the subjects of an object by a predicate in constant time. It suits
 * a small set of quads that is read often, and can record which terms a computation looked up, so
 * that its result can be kept until one of their statements changes (see {@link recordReads}). The
 * graphs of a {@link Store}, which has indexes of its own, are read through a {@link DatasetView}.
 *
 * Equal quads are kept as given, and the graph of a quad is ignored. The subjects of an object are
 * indexed per predicate on the first lookup with that predicate, since paths are rarely followed
 * backwards.
 */
export class QuadIndex implements IndexedGraph {
    /**
     * The statements by the key of their subject, in the order the subjects were first added.
     */
    private readonly _subjects = new Map<string, SubjectEntry>();

    /**
     * The quads by the IRI of their predicate, from which the subjects of objects are indexed.
     */
    private readonly _quadsByPredicate = new Map<string, rdfjs.Quad[]>();

    /**
     * The subjects by the key of their object, per IRI of a predicate looked up backwards.
     */
    private readonly _inverse = new Map<string, Map<string, rdfjs.Term[]>>();

    /**
     * The keys of the terms looked up while reads are recorded, see {@link recordReads}. Nested
     * recordings share it: each reads its part from where it started.
     */
    private readonly _reads: string[] = [];

    /**
     * The number of recordings running, see {@link recordReads}.
     */
    private _recordings = 0;

    /**
     * Create an index over quads.
     * @param quads The quads; the graph they are in is ignored.
     */
    constructor(quads: Iterable<rdfjs.Quad>) {
        for (const quad of quads) {
            this.add(quad);
        }
    }

    /**
     * Get the objects of the statements with a subject and a predicate.
     * @param subject The subject.
     * @param predicate The IRI of the predicate.
     * @returns The objects, in the order they were added.
     */
    getObjects(subject: rdfjs.Term, predicate: string): readonly rdfjs.Term[] {
        const key = QuadIndex.getTermKey(subject);

        if (this._recordings > 0) {
            this._reads.push(key);
        }

        return this._subjects.get(key)?.objects.get(predicate) ?? NONE;
    }

    /**
     * Get the subjects of the statements with a predicate and an object.
     * @param predicate The IRI of the predicate.
     * @param object The object.
     * @returns The subjects, in the order they were added.
     */
    getSubjects(predicate: string, object: rdfjs.Term): readonly rdfjs.Term[] {
        const key = QuadIndex.getTermKey(object);

        if (this._recordings > 0) {
            this._reads.push(key);
        }

        return this._getInverse(predicate).get(key) ?? NONE;
    }

    /**
     * Run a function and collect the terms it looks up statements of: the subjects it asks for
     * objects of and the objects it asks for subjects of. A result computed from the index depends
     * only on the statements of these terms, so it stays valid until one of them changes.
     * A recording around this one sees the same reads.
     * @param run The function.
     * @param ignoredKey The key of a term the caller depends on anyway, such as the subject being
     * validated, which is left out of the reads.
     * @returns Its result and the keys of the terms, see {@link getTermKey}. A key read several
     * times may be listed more than once.
     */
    recordReads<T>(run: () => T, ignoredKey?: string): { readonly result: T; readonly reads: readonly string[] } {
        const start = this._reads.length;

        this._recordings++;

        try {
            const result = run();

            return { result, reads: this._readsSince(start, ignoredKey) };
        } finally {
            this._recordings--;

            if (this._recordings === 0) {
                this._reads.length = 0;
            }
        }
    }

    /**
     * Get the keys read since a position of the recorded reads, without repeats of the same key
     * in a row and without a key to ignore.
     * @param start The position.
     * @param ignoredKey The key to leave out.
     * @returns The keys, or one shared empty array when there are none.
     */
    private _readsSince(start: number, ignoredKey: string | undefined): readonly string[] {
        let reads: string[] | undefined;
        let previous: string | undefined;

        for (let index = start; index < this._reads.length; index++) {
            const key = this._reads[index];

            if (key !== ignoredKey && key !== previous) {
                (reads ??= []).push(key);
                previous = key;
            }
        }

        return reads ?? NONE;
    }

    /**
     * Get the IRIs of the types a subject is stated to have.
     * @param subject The subject.
     * @returns The IRIs of its `rdf:type` objects that are named nodes.
     */
    getTypes(subject: rdfjs.Term): string[] {
        const result: string[] = [];

        for (const type of this.getObjects(subject, RDF.type)) {
            if (type.termType === 'NamedNode') {
                result.push(type.value);
            }
        }

        return result;
    }

    /**
     * Indicate whether a term is the subject of any statement.
     * @param subject The term.
     * @returns `true` when the index holds a statement about it.
     */
    hasSubject(subject: rdfjs.Term): boolean {
        return this._subjects.has(QuadIndex.getTermKey(subject));
    }

    /**
     * Get the subjects of all statements.
     * @returns The subjects, each once, in the order they were first added.
     */
    *getAllSubjects(): IterableIterator<rdfjs.Term> {
        for (const entry of this._subjects.values()) {
            yield entry.term;
        }
    }

    /**
     * Get a key that identifies a term by its type and value, and for a literal also by its
     * language and datatype. A named node is keyed by its IRI, which no other key equals: blank node
     * keys start with `_:` and literal keys with a quote, neither of which an absolute IRI does.
     * @param term The term.
     * @returns The key.
     */
    static getTermKey(term: rdfjs.Term): string {
        switch (term.termType) {
            case 'NamedNode':
                return term.value;
            case 'BlankNode':
                return `_:${term.value}`;
            case 'Literal':
                return `"${term.value}"@${term.language}^^${term.datatype.value}`;
            default:
                return `${term.termType}:${term.value}`;
        }
    }

    /**
     * Add a quad to the index.
     * @param quad The quad.
     */
    add(quad: rdfjs.Quad): void {
        const subjectKey = QuadIndex.getTermKey(quad.subject);
        const predicate = quad.predicate.value;

        let entry = this._subjects.get(subjectKey);

        if (!entry) {
            entry = { term: quad.subject, objects: new Map() };
            this._subjects.set(subjectKey, entry);
        }

        QuadIndex._push(entry.objects, predicate, quad.object);
        QuadIndex._push(this._quadsByPredicate, predicate, quad);

        const inverse = this._inverse.get(predicate);

        if (inverse) {
            QuadIndex._push(inverse, QuadIndex.getTermKey(quad.object), quad.subject);
        }
    }

    /**
     * Remove a statement from the index, with all equal quads: a graph holds a statement once, so
     * a statement deleted from it is gone however often its quad was added.
     * @param quad The quad of the statement.
     * @returns `true` when the index held the statement.
     */
    delete(quad: rdfjs.Quad): boolean {
        const subjectKey = QuadIndex.getTermKey(quad.subject);
        const predicate = quad.predicate.value;
        const entry = this._subjects.get(subjectKey);
        const quads = this._quadsByPredicate.get(predicate);

        if (!entry || !quads || QuadIndex._removeAll(quads, candidate => candidate.subject.equals(quad.subject) && candidate.object.equals(quad.object)) === 0) {
            return false;
        }

        QuadIndex._removeTerm(entry.objects, predicate, quad.object);

        if (entry.objects.size === 0) {
            this._subjects.delete(subjectKey);
        }

        const inverse = this._inverse.get(predicate);

        if (inverse) {
            QuadIndex._removeTerm(inverse, QuadIndex.getTermKey(quad.object), quad.subject);
        }

        return true;
    }

    /**
     * Get the subjects by the key of their object for a predicate, indexing them on the first call.
     * @param predicate The IRI of the predicate.
     * @returns The subjects by object key.
     */
    private _getInverse(predicate: string): Map<string, rdfjs.Term[]> {
        let inverse = this._inverse.get(predicate);

        if (!inverse) {
            inverse = new Map();

            for (const quad of this._quadsByPredicate.get(predicate) ?? NONE) {
                QuadIndex._push(inverse, QuadIndex.getTermKey(quad.object), quad.subject);
            }

            this._inverse.set(predicate, inverse);
        }

        return inverse;
    }

    /**
     * Remove the values equal to a term from the list of a key in a map, and the key when its list
     * becomes empty.
     * @param map The map.
     * @param key The key.
     * @param term The term to remove.
     */
    private static _removeTerm(map: Map<string, rdfjs.Term[]>, key: string, term: rdfjs.Term): void {
        const values = map.get(key);

        if (values && QuadIndex._removeAll(values, value => value.equals(term)) > 0 && values.length === 0) {
            map.delete(key);
        }
    }

    /**
     * Remove the values of an array that match a condition, in place, so that those who hold the
     * array see the change.
     * @param values The array.
     * @param matches The condition.
     * @returns The number of values removed.
     */
    private static _removeAll<T>(values: T[], matches: (value: T) => boolean): number {
        let kept = 0;

        for (const value of values) {
            if (!matches(value)) {
                values[kept++] = value;
            }
        }

        const removed = values.length - kept;

        values.length = kept;

        return removed;
    }

    /**
     * Append a value to the list of a key in a map.
     * @param map The map.
     * @param key The key.
     * @param value The value to append.
     */
    private static _push<T>(map: Map<string, T[]>, key: string, value: T): void {
        const values = map.get(key);

        if (values) {
            values.push(value);
        } else {
            map.set(key, [value]);
        }
    }
}
