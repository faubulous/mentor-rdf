import * as rdfjs from "@rdfjs/types";
import { SH } from "../../ontologies";
import { RdfDataFactory } from "../rdf-data-factory";
import { IriConformance, IriDocument, IriShape } from "./iri-shape";
import { IriShapeSet } from "./iri-shape-set";

/**
 * The status code of a validation result: what is wrong with the IRI of a resource.
 */
export type IriValidationStatusCode =
    | 'iri-nonconforming'
    | 'iri-collision'
    | 'iri-pending'
    | 'iri-template-ambiguous'
    | 'iri-invalid'
    | 'iri-no-namespace'
    | 'iri-shape-conflict';

/**
 * A result of validating the IRIs of a document, named after the SHACL validation result it
 * resembles: about the IRI of a focus node, or about the document when it has none.
 */
export interface IriValidationResult {
    /**
     * What is wrong.
     */
    readonly code: IriValidationStatusCode;

    /**
     * The resource whose IRI the result is about; `undefined` for a result about the document.
     */
    readonly focusNode?: rdfjs.NamedNode;

    /**
     * How serious it is: the IRI of `sh:Violation`, `sh:Warning` or `sh:Info`.
     */
    readonly severity: string;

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
    readonly sourceShape?: IriShape;
}

/**
 * Options of an {@link IriValidator}.
 */
export interface IriValidationOptions {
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
 * Validates the IRIs of the resources of a document against IRI shapes. Linear in the size of the
 * document: one pass over its subjects, lookups in its graph for the paths of the templates.
 */
export class IriValidator {
    /**
     * The shapes the IRIs are validated against.
     */
    private readonly _shapes: IriShapeSet;

    /**
     * The options.
     */
    private readonly _options: IriValidationOptions;

    /**
     * Create a validator.
     * @param shapes The shapes the IRIs are validated against.
     * @param options The class hierarchy and the IRIs defined elsewhere.
     */
    constructor(shapes: IriShapeSet, options: IriValidationOptions = {}) {
        this._shapes = shapes;
        this._options = options;
    }

    /**
     * Validate the IRIs of the typed, named resources of a document.
     * @param document The document.
     * @param validateIri Validates the IRI of a resource against the shape that names it; by
     * default {@link IriShape.validate}. An {@link IncrementalIriValidator} passes the conformance
     * it kept.
     * @returns The results, in the order of the subjects; a missing namespace is reported once.
     */
    validate(document: IriDocument, validateIri: (subject: rdfjs.NamedNode, shape: IriShape) => IriConformance = (subject, shape) => shape.validate(subject, document)): IriValidationResult[] {
        if (this._shapes.isEmpty) {
            return [];
        }

        const match = this._shapes.createMatcher(this._options.getSuperClasses ?? (() => []));
        const results: IriValidationResult[] = [];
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
                results.push(IriValidator._getConflictResult(subject, matched.shapes));

                continue;
            }

            const result = this._getResult(subject, matched.shape, validateIri(subject, matched.shape), document);

            if (result?.code === 'iri-no-namespace') {
                if (!namespaceReported) {
                    results.push(result);
                    namespaceReported = true;
                }
            } else if (result) {
                results.push(result);
            }
        }

        return results;
    }

    /**
     * Get the validation result for the conformance of the IRI of one resource.
     * @param focusNode The resource.
     * @param sourceShape The shape it is named by.
     * @param conformance How its IRI conforms to the shape.
     * @param document The document it is described in.
     * @returns A result, or `undefined` when the IRI follows the shape or is not validated.
     */
    private _getResult(focusNode: rdfjs.NamedNode, sourceShape: IriShape, conformance: IriConformance, document: IriDocument): IriValidationResult | undefined {
        switch (conformance.kind) {
            case 'conforming':
            case 'external':
                return undefined;
            case 'nonconforming':
                if (conformance.expected !== undefined && this._isDefined(conformance.expected, document)) {
                    return { code: 'iri-collision', focusNode, severity: SH.Violation, sourceShape, expected: conformance.expected, message: `The IRI should be <${conformance.expected}>, but that IRI is already defined.` };
                }

                return {
                    code: 'iri-nonconforming',
                    focusNode,
                    severity: sourceShape.severity,
                    sourceShape,
                    expected: conformance.expected,
                    message: conformance.expected !== undefined ? `The IRI does not follow its IRI shape; it should be <${conformance.expected}>.` : `The IRI does not follow its IRI shape '${sourceShape.localPart.source}'.`
                };
            case 'pending':
                return { code: 'iri-pending', focusNode, severity: SH.Warning, sourceShape, message: `The IRI cannot be made yet: {${conformance.slot}} has no value.` };
            case 'ambiguous':
                return { code: 'iri-template-ambiguous', focusNode, severity: SH.Warning, sourceShape, message: `The IRI cannot be made: {${conformance.slot}} has several values (${conformance.values.join(', ')}).` };
            case 'invalid':
                return { code: 'iri-invalid', focusNode, severity: SH.Warning, sourceShape, message: `'${conformance.text}' cannot be the ${conformance.part === 'namespace' ? 'namespace' : 'local part'} of an IRI.` };
            case 'no-namespace':
                return { code: 'iri-no-namespace', severity: SH.Warning, sourceShape, message: 'No IRIs can be made in this document: it declares no empty prefix and no base, and the IRI shape names no namespace.' };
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
     * Get the result for a resource that several shapes apply to equally.
     * @param focusNode The resource.
     * @param shapes The shapes.
     * @returns The result.
     */
    private static _getConflictResult(focusNode: rdfjs.NamedNode, shapes: readonly IriShape[]): IriValidationResult {
        const names = shapes.flatMap(shape => shape.nodeShapes).map(nodeShape => `<${nodeShape}>`).join(', ');

        return { code: 'iri-shape-conflict', focusNode, severity: SH.Warning, message: `Several IRI shapes apply to the resource equally: ${names}.` };
    }
}
