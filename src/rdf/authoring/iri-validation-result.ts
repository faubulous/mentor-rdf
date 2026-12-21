import * as rdfjs from "@rdfjs/types";
import { IriShape } from "./iri-shape";
import { IriValidationStatusCode } from "./iri-validation-status-code";
import { ValueShape } from "./value-shape";

/**
 * A result of validating the IRIs and generated values of a document, named after the SHACL
 * validation result it resembles: about the IRI of a focus node or a value of one of its
 * properties, or about the document when it has none.
 */
export interface IriValidationResult {
    /**
     * What is wrong.
     */
    readonly code: IriValidationStatusCode;

    /**
     * The resource the result is about; `undefined` for a result about the document.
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

    /**
     * The value shape that makes the value the result is about; its `path` is the property.
     */
    readonly valueShape?: ValueShape;

    /**
     * The value the property should have, where the statements tell it.
     */
    readonly expectedValue?: rdfjs.Term;

    /**
     * For `UndeclaredPrefix`, the prefix a template reads with `{prefix:ex}` that the document does
     * not declare.
     */
    readonly prefix?: string;
}
