import * as rdfjs from "@rdfjs/types";
import { IriDocumentChecker, IriDocumentCheckerOptions, IriReport } from "./iri-document-checker";
import { IriCheckResult, IriDocument, IriShape } from "./iri-shape";
import { IriShapeSet } from "./iri-shape-set";
import { QuadIndex } from "./quad-index";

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
 * The result of checking the IRI of a resource, kept until a statement it was read from changes.
 */
interface KeptResult {
    /**
     * The shape the resource was checked against.
     */
    readonly shape: IriShape;

    /**
     * The result.
     */
    readonly result: IriCheckResult;

    /**
     * The keys of the other terms whose statements the result was read from.
     */
    readonly reads: readonly string[];
}

/**
 * Checks the IRIs of one document as it is edited. It keeps the index of the document and the
 * result of each resource, and after an edit evaluates the templates again only for the resources
 * whose result read a statement the edit changed. The shapes are matched to every resource on each
 * check, so that a change of the class hierarchy, wherever it is stated, is never missed.
 */
export class IncrementalIriChecker {
    /**
     * The document, with the index that edits are applied to.
     */
    readonly document: IriDocument;

    /**
     * Matches the shapes and turns results into reports.
     */
    private readonly _checker: IriDocumentChecker;

    /**
     * The predicates the templates of the shapes read; statements of other predicates are not
     * indexed.
     */
    private readonly _predicates: ReadonlySet<string>;

    /**
     * The kept results by the IRI of their resource.
     */
    private _results = new Map<string, KeptResult>();

    /**
     * The resources whose result read the statements of a term, by the key of the term.
     */
    private readonly _dependents = new Map<string, Set<string>>();

    /**
     * The keys of the terms whose statements changed since the last check.
     */
    private readonly _changed = new Set<string>();

    /**
     * Create a checker for a document.
     * @param shapes The shapes the IRIs are checked against.
     * @param options The class hierarchy and the IRIs defined elsewhere.
     * @param quads The statements of the document; only those the shapes read are kept.
     * @param prefixes The namespaces of the prefixes the document declares.
     * @param base The base IRI of the document, if any.
     */
    constructor(shapes: IriShapeSet, options: IriDocumentCheckerOptions, quads: Iterable<rdfjs.Quad>, prefixes: Readonly<Record<string, string>>, base?: string) {
        this._checker = new IriDocumentChecker(shapes, options);
        this._predicates = shapes.predicates;
        this.document = { graph: new QuadIndex(this._filter(quads)), prefixes, base };
    }

    /**
     * Apply an edit of the document. The results it may change are evaluated again on the next
     * {@link check}.
     * @param change The statements the edit added and deleted.
     */
    update(change: IriDocumentChange): void {
        for (const quad of this._filter(change.deleted)) {
            this.document.graph.delete(quad);
            this._markChanged(quad);
        }

        for (const quad of this._filter(change.added)) {
            this.document.graph.add(quad);
            this._markChanged(quad);
        }
    }

    /**
     * Check the IRIs of the document.
     * @returns The reports, as {@link IriDocumentChecker.check} gives them.
     */
    check(): IriReport[] {
        const previous = this._results;
        const stale = this._getStaleResources();

        this._results = new Map();

        const reports = this._checker.check(this.document, (subject, shape) => this._evaluate(subject, shape, previous.get(subject.value), stale.has(subject.value)));

        // The resources that are no longer named by a shape.
        for (const [iri, kept] of previous) {
            if (!this._results.has(iri)) {
                this._forget(iri, kept);
            }
        }

        this._changed.clear();

        return reports;
    }

    /**
     * Get the result of a resource: the kept one if it was checked against the same shape and
     * nothing it read has changed, otherwise a new one.
     * @param subject The resource.
     * @param shape The shape that names it.
     * @param kept The result kept from the last check, if any.
     * @param isStale Whether a statement the kept result was read from has changed.
     * @returns The result.
     */
    private _evaluate(subject: rdfjs.NamedNode, shape: IriShape, kept: KeptResult | undefined, isStale: boolean): IriCheckResult {
        if (kept?.shape === shape && !isStale) {
            this._results.set(subject.value, kept);

            return kept.result;
        }

        if (kept) {
            this._forget(subject.value, kept);
        }

        const { result, reads } = this.document.graph.recordReads(() => shape.check(subject, this.document));
        const others = [...reads].filter(read => read !== subject.value);

        for (const read of others) {
            let dependents = this._dependents.get(read);

            if (!dependents) {
                dependents = new Set();
                this._dependents.set(read, dependents);
            }

            dependents.add(subject.value);
        }

        this._results.set(subject.value, { shape, result, reads: others });

        return result;
    }

    /**
     * Get the resources whose kept result may have changed: those whose statements changed and
     * those whose result read the statements of a changed term.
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
     * Drop a result that is no longer kept from the dependencies.
     * @param iri The IRI of its resource.
     * @param kept The result.
     */
    private _forget(iri: string, kept: KeptResult): void {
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
    private *_filter(quads: Iterable<rdfjs.Quad>): Generator<rdfjs.Quad> {
        for (const quad of quads) {
            if (this._predicates.has(quad.predicate.value)) {
                yield quad;
            }
        }
    }
}
