import * as rdfjs from "@rdfjs/types";
import { RDF } from "../../ontologies";
import { IndexedGraph } from "../indexed-graph";

/**
 * The statements of a document as a resource being minted will have them: its generated values
 * added, and once its IRI is made, the resource under that IRI wherever it is subject or object.
 * The graph of the document is not changed.
 */
export class MintingGraph implements IndexedGraph {
    /**
     * The statements of the document.
     */
    private readonly _graph: IndexedGraph;

    /**
     * The resource as the document names it.
     */
    private readonly _resource: rdfjs.Term;

    /**
     * The resource as it is named now: its new IRI once it is made, else as the document names it.
     */
    private _name: rdfjs.Term;

    /**
     * The generated values of the resource, by predicate.
     */
    private readonly _valuesByPredicate = new Map<string, rdfjs.Term[]>();

    /**
     * Create the graph of a resource being minted.
     * @param graph The statements of the document.
     * @param resource The resource, as the document names it.
     */
    constructor(graph: IndexedGraph, resource: rdfjs.Term) {
        this._graph = graph;
        this._resource = resource;
        this._name = resource;
    }

    /**
     * The resource as it is named now: its new IRI once it is made, else as the document names it.
     */
    get name(): rdfjs.Term {
        return this._name;
    }

    /**
     * Name the resource by its new IRI.
     * @param iri The IRI.
     */
    rename(iri: rdfjs.NamedNode): void {
        this._name = iri;
    }

    /**
     * Add a generated value of the resource.
     * @param predicate The IRI of the property.
     * @param value The value.
     */
    addValue(predicate: string, value: rdfjs.Term): void {
        this._valuesByPredicate.set(predicate, [...this._valuesByPredicate.get(predicate) ?? [], value]);
    }

    /**
     * Get the objects of the statements with a subject and a predicate, the resource by its new IRI
     * and with its generated values.
     * @param subject The subject.
     * @param predicate The IRI of the predicate.
     * @returns The objects.
     */
    getObjects(subject: rdfjs.Term, predicate: string): readonly rdfjs.Term[] {
        if (!subject.equals(this._name)) {
            return subject.equals(this._resource) ? [] : this._graph.getObjects(subject, predicate).map(object => this._rename(object));
        }

        const objects = this._graph.getObjects(this._resource, predicate).map(object => this._rename(object));

        return [...objects, ...this._valuesByPredicate.get(predicate) ?? []];
    }

    /**
     * Get the subjects of the statements with a predicate and an object, the resource by its new IRI
     * and with its generated values.
     * @param predicate The IRI of the predicate.
     * @param object The object.
     * @returns The subjects.
     */
    getSubjects(predicate: string, object: rdfjs.Term): readonly rdfjs.Term[] {
        if (object.equals(this._resource) && !object.equals(this._name)) {
            return [];
        }

        const subjects = this._graph.getSubjects(predicate, object.equals(this._name) ? this._resource : object).map(subject => this._rename(subject));
        const isGenerated = this._valuesByPredicate.get(predicate)?.some(value => value.equals(object)) ?? false;

        return isGenerated ? [...subjects, this._name] : subjects;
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
     * Indicate whether a term is the subject of any statement; the resource only by its new IRI.
     * @param subject The term.
     * @returns `true` when the graph holds a statement about it.
     */
    hasSubject(subject: rdfjs.Term): boolean {
        if (subject.equals(this._name)) {
            return this._graph.hasSubject(this._resource) || this._valuesByPredicate.size > 0;
        }

        return !subject.equals(this._resource) && this._graph.hasSubject(subject);
    }

    /**
     * Get the subjects of all statements, the resource by its new IRI.
     * @returns The subjects, each once.
     */
    *getAllSubjects(): Iterable<rdfjs.Term> {
        for (const subject of this._graph.getAllSubjects()) {
            if (!subject.equals(this._resource) && !subject.equals(this._name)) {
                yield subject;
            }
        }

        if (this.hasSubject(this._name)) {
            yield this._name;
        }
    }

    /**
     * Get a term as it is named now: the new IRI in place of the resource.
     * @param term The term.
     * @returns The term, renamed when it is the resource.
     */
    private _rename(term: rdfjs.Term): rdfjs.Term {
        return term.equals(this._resource) ? this._name : term;
    }
}
