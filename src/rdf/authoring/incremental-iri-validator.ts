import * as rdfjs from "@rdfjs/types";
import { QuadIndex } from "../quad-index";
import { IriConformance, IriDocument, IriShape } from "./iri-shape";
import { IriShapeSet } from "./iri-shape-set";
import { IriValidationOptions, IriValidationResult, IriValidator } from "./iri-validator";

/**
 * The statements added to and deleted from a document by an edit.
 */
export interface IriDocumentChange {
    /**
     * The statements the edit added.
     */
    readonly added: Iterable<rdfjs.Quad>;

    /**
     * The statements the edit deleted.
     */
    readonly deleted: Iterable<rdfjs.Quad>;
}

/**
 * How the IRI of a resource conforms to its shape, kept until a statement it was read from changes.
 */
interface KeptConformance {
    /**
     * The shape the resource was validated against.
     */
    readonly shape: IriShape;

    /**
     * The conformance.
     */
    readonly conformance: IriConformance;

    /**
     * The keys of the other terms whose statements the conformance was read from.
     */
    readonly reads: readonly string[];
}

/**
 * Validates the IRIs of one document as it is edited. It keeps an index of the document and the
 * conformance of each resource, and after an edit evaluates the templates again only for the
 * resources whose conformance read a statement the edit changed. The shapes are matched to every
 * resource on each validation, so that a change of the class hierarchy, wherever it is stated, is
 * never missed.
 */
export class IncrementalIriValidator {
    /**
     * The document, with the index that edits are applied to.
     */
    readonly document: IriDocument & { readonly graph: QuadIndex };

    /**
     * Matches the shapes and turns the conformance of resources into results.
     */
    private readonly _validator: IriValidator;

    /**
     * The predicates the templates of the shapes read; statements of other predicates are not
     * indexed.
     */
    private readonly _predicates: ReadonlySet<string>;

    /**
     * The kept conformance by the IRI of its resource.
     */
    private _kept = new Map<string, KeptConformance>();

    /**
     * The resources whose conformance read the statements of a term, by the key of the term.
     */
    private readonly _dependents = new Map<string, Set<string>>();

    /**
     * The keys of the terms whose statements changed since the last validation.
     */
    private readonly _changed = new Set<string>();

    /**
     * Create a validator for a document.
     * @param shapes The shapes the IRIs are validated against.
     * @param options The class hierarchy and the IRIs defined elsewhere.
     * @param quads The statements of the document; only those the shapes read are kept.
     * @param prefixes The namespaces of the prefixes the document declares.
     * @param base The base IRI of the document, if any.
     */
    constructor(shapes: IriShapeSet, options: IriValidationOptions, quads: Iterable<rdfjs.Quad>, prefixes: Readonly<Record<string, string>>, base?: string) {
        this._validator = new IriValidator(shapes, options);
        this._predicates = shapes.predicates;
        this.document = { graph: new QuadIndex(this._getReadStatements(quads)), prefixes, base };
    }

    /**
     * Apply an edit of the document. The conformance it may change is evaluated again on the next
     * {@link validate}.
     * @param change The statements the edit added and deleted.
     */
    update(change: IriDocumentChange): void {
        for (const quad of this._getReadStatements(change.deleted)) {
            this.document.graph.delete(quad);
            this._markChanged(quad);
        }

        for (const quad of this._getReadStatements(change.added)) {
            this.document.graph.add(quad);
            this._markChanged(quad);
        }
    }

    /**
     * Validate the IRIs of the document.
     * @returns The results, as {@link IriValidator.validate} gives them.
     */
    validate(): IriValidationResult[] {
        const previous = this._kept;
        const stale = this._getStaleResources();

        this._kept = new Map();

        const results = this._validator.validate(this.document, (subject, shape) => this._getConformance(subject, shape, previous.get(subject.value), stale.has(subject.value)));

        // The resources that are no longer named by a shape.
        for (const [iri, kept] of previous) {
            if (!this._kept.has(iri)) {
                this._forget(iri, kept);
            }
        }

        this._changed.clear();

        return results;
    }

    /**
     * Get the conformance of a resource: the kept one if it was validated against the same shape
     * and nothing it read has changed, otherwise a new one.
     * @param subject The resource.
     * @param shape The shape that names it.
     * @param kept The conformance kept from the last validation, if any.
     * @param isStale Whether a statement the kept conformance was read from has changed.
     * @returns The conformance.
     */
    private _getConformance(subject: rdfjs.NamedNode, shape: IriShape, kept: KeptConformance | undefined, isStale: boolean): IriConformance {
        if (kept?.shape === shape && !isStale) {
            this._kept.set(subject.value, kept);

            return kept.conformance;
        }

        if (kept) {
            this._forget(subject.value, kept);
        }

        const { result: conformance, reads } = this.document.graph.recordReads(() => shape.validate(subject, this.document), subject.value);

        for (const read of reads) {
            let dependents = this._dependents.get(read);

            if (!dependents) {
                dependents = new Set();
                this._dependents.set(read, dependents);
            }

            dependents.add(subject.value);
        }

        this._kept.set(subject.value, { shape, conformance, reads });

        return conformance;
    }

    /**
     * Get the resources whose kept conformance may have changed: those whose statements changed
     * and those whose conformance read the statements of a changed term.
     * @returns The IRIs of the resources.
     */
    private _getStaleResources(): Set<string> {
        const stale = new Set<string>();

        for (const key of this._changed) {
            stale.add(key);
            this._dependents.get(key)?.forEach(dependent => stale.add(dependent));
        }

        return stale;
    }

    /**
     * Drop a conformance that is no longer kept from the dependencies.
     * @param iri The IRI of its resource.
     * @param kept The conformance.
     */
    private _forget(iri: string, kept: KeptConformance): void {
        for (const read of kept.reads) {
            const dependents = this._dependents.get(read);

            dependents?.delete(iri);

            if (dependents?.size === 0) {
                this._dependents.delete(read);
            }
        }
    }

    /**
     * Take note that the statements of the subject and the object of a quad changed: the subject
     * may have other types or values, and the object other subjects pointing to it.
     * @param quad The added or deleted quad.
     */
    private _markChanged(quad: rdfjs.Quad): void {
        this._changed.add(QuadIndex.getTermKey(quad.subject));
        this._changed.add(QuadIndex.getTermKey(quad.object));
    }

    /**
     * Keep the statements of the predicates the shapes read.
     * @param quads The statements.
     * @returns Those of the predicates the shapes read.
     */
    private *_getReadStatements(quads: Iterable<rdfjs.Quad>): Generator<rdfjs.Quad> {
        for (const quad of quads) {
            if (this._predicates.has(quad.predicate.value)) {
                yield quad;
            }
        }
    }
}
