import * as rdfjs from "@rdfjs/types";
import { IriTemplateFailureReason } from "./iri-template-failure-reason";

/**
 * The status of the value of a property against its value shape: conforming, missing, not the
 * generated one, or why it cannot be validated.
 */
export type ValueStatus =
    | {
        readonly kind: 'conforming';
        /**
         * The one value of the property.
         */
        readonly value: rdfjs.Term;
    }
    | {
        readonly kind: 'missing';
        /**
         * The value the property should have; `undefined` for a template that makes up a number or
         * an identifier.
         */
        readonly expected?: rdfjs.Term;
    }
    | {
        readonly kind: 'nonconforming';
        /**
         * The value the property should have; `undefined` for a template that makes up a number or
         * an identifier.
         */
        readonly expected?: rdfjs.Term;
    }
    | {
        readonly kind: 'invalid';
        /**
         * The generated text, which cannot be the IRI the value shape makes.
         */
        readonly text: string;
    }
    | IriTemplateFailureReason;
