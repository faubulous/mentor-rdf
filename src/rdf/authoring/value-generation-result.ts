import * as rdfjs from "@rdfjs/types";
import { IriTemplateFailureReason } from "./iri-template-failure-reason";

/**
 * The result of making the value of a property: the value, or why it cannot be made.
 */
export type ValueGenerationResult =
    | { readonly kind: 'value'; readonly value: rdfjs.Term }
    | { readonly kind: 'invalid'; readonly text: string }
    | IriTemplateFailureReason;
