import * as rdfjs from "@rdfjs/types";
import { RdfDataFactory } from "../rdf/rdf-data-factory";
import { IriCheckResult, IriDocument, IriSeverity, IriShape } from "./iri-shape";
import { IriShapeSet } from "./iri-shape-set";

/**
 * What a report about the IRI of a resource says.
 */
export type IriReportCode =
    | 'iri-nonconforming'
    | 'iri-collision'
    | 'iri-pending'
    | 'iri-template-ambiguous'
    | 'iri-invalid'
    | 'iri-no-namespace'
    | 'iri-shape-conflict';

/**
 * A report about the IRI of a resource, or about the document when it is about no resource.
 */
export interface IriReport {
    /**
     * What the report says.
     */
    readonly code: IriReportCode;

    /**
     * The resource the report is about; `undefined` for a report about the document.
     */
    readonly subject?: rdfjs.NamedNode;

    /**
     * How serious it is.
     */
    readonly severity: IriSeverity;

    /**
     * What is wrong, in a sentence for the author of the document.
     */
    readonly message: string;

    /**
     * The IRI the resource should have, where the statements tell it.
     */
    readonly expected?: string;

    /**
     * The IRI shape the resource is named by, where one applies.
     */
    readonly shape?: IriShape;
}

/**
 * Options of a {@link IriDocumentChecker}.
 */
export interface IriDocumentCheckerOptions {
    /**
     * Gives the direct super classes of a class, so that a shape targeting a class also names the
     * instances of its subclasses.
     */
    readonly getSuperClasses?: (classIri: string) => Iterable<string>;

    /**
     * Indicates whether an IRI is described anywhere the graph of the document does not cover, such
     * as in another file of the workspace, or in statements of the document its graph leaves out,
     * so that an IRI a resource should get but is taken is reported as a collision.
     */
    readonly isDefinedElsewhere?: (iri: string) => boolean;
}

/**
 * Checks the IRIs of the resources of a document against IRI shapes. Linear in the size of the
 * document: one pass over its subjects, index lookups for the paths of the templates.
 */
export class IriDocumentChecker {
    /**
     * The shapes the IRIs are checked against.
     */
    private readonly _shapes: IriShapeSet;

    /**
     * The options.
     */
    private readonly _options: IriDocumentCheckerOptions;

    /**
     * Create a checker.
     * @param shapes The shapes the IRIs are checked against.
     * @param options The class hierarchy and the IRIs defined elsewhere.
     */
    constructor(shapes: IriShapeSet, options: IriDocumentCheckerOptions = {}) {
        this._shapes = shapes;
        this._options = options;
    }

    /**
     * Check the IRIs of the typed, named resources of a document.
     * @param document The document.
     * @param evaluate Checks the IRI of a resource against the shape that names it; by default
     * {@link IriShape.check}. An {@link IncrementalIriChecker} passes the results it kept.
     * @returns The reports, in the order of the subjects; a missing namespace is reported once.
     */
    check(document: IriDocument, evaluate: (subject: rdfjs.NamedNode, shape: IriShape) => IriCheckResult = (subject, shape) => shape.check(subject, document)): IriReport[] {
        if (this._shapes.isEmpty) {
            return [];
        }

        const match = this._shapes.createMatcher(this._options.getSuperClasses ?? (() => []));
        const reports: IriReport[] = [];
        let namespaceReported = false;

        for (const subject of document.graph.getAllSubjects()) {
            if (subject.termType !== 'NamedNode') {
                continue;
            }

            const types = document.graph.getTypes(subject);
            const matched = types.length > 0 ? match(types) : undefined;

            if (!matched) {
                continue;
            }

            if (matched.kind === 'conflict') {
                reports.push(IriDocumentChecker._conflictReport(subject, matched.shapes));

                continue;
            }

            const report = this._toReport(subject, matched.shape, evaluate(subject, matched.shape), document);

            if (report?.code === 'iri-no-namespace') {
                if (!namespaceReported) {
                    reports.push(report);
                    namespaceReported = true;
                }
            } else if (report) {
                reports.push(report);
            }
        }

        return reports;
    }

    /**
     * Report the result of checking the IRI of one resource.
     * @param subject The resource.
     * @param shape The shape it is named by.
     * @param result The result of checking its IRI against the shape.
     * @param document The document it is described in.
     * @returns A report, or `undefined` when the IRI follows the shape or is not checked.
     */
    private _toReport(subject: rdfjs.NamedNode, shape: IriShape, result: IriCheckResult, document: IriDocument): IriReport | undefined {
        switch (result.kind) {
            case 'conforming':
            case 'external':
                return undefined;
            case 'nonconforming':
                if (result.expected !== undefined && this._isDefined(result.expected, document)) {
                    return { code: 'iri-collision', subject, severity: 'error', shape, expected: result.expected, message: `The IRI should be <${result.expected}>, but that IRI is already defined.` };
                }

                return {
                    code: 'iri-nonconforming',
                    subject,
                    severity: shape.severity,
                    shape,
                    expected: result.expected,
                    message: result.expected !== undefined ? `The IRI does not follow its IRI shape; it should be <${result.expected}>.` : `The IRI does not follow its IRI shape '${shape.localPart.source}'.`
                };
            case 'pending':
                return { code: 'iri-pending', subject, severity: 'warning', shape, message: `The IRI cannot be made yet: {${result.slot}} has no value.` };
            case 'ambiguous':
                return { code: 'iri-template-ambiguous', subject, severity: 'warning', shape, message: `The IRI cannot be made: {${result.slot}} has several values (${result.values.join(', ')}).` };
            case 'invalid':
                return { code: 'iri-invalid', subject, severity: 'warning', shape, message: `'${result.text}' cannot be the ${result.part === 'namespace' ? 'namespace' : 'local part'} of an IRI.` };
            case 'no-namespace':
                return { code: 'iri-no-namespace', severity: 'warning', shape, message: 'No IRIs can be made in this document: it declares no empty prefix and no base, and the IRI shape names no namespace.' };
        }
    }

    /**
     * Indicate whether an IRI is described in the document or elsewhere.
     * @param iri The IRI.
     * @param document The document.
     * @returns `true` when a resource of that IRI exists.
     */
    private _isDefined(iri: string, document: IriDocument): boolean {
        return document.graph.hasSubject(RdfDataFactory.namedNode(iri)) || (this._options.isDefinedElsewhere?.(iri) ?? false);
    }

    /**
     * Report a resource that several shapes apply to equally.
     * @param subject The resource.
     * @param shapes The shapes.
     * @returns The report.
     */
    private static _conflictReport(subject: rdfjs.NamedNode, shapes: readonly IriShape[]): IriReport {
        const names = shapes.flatMap(shape => shape.nodeShapes).map(nodeShape => `<${nodeShape}>`).join(', ');

        return { code: 'iri-shape-conflict', subject, severity: 'warning', message: `Several IRI shapes apply to the resource equally: ${names}.` };
    }
}
