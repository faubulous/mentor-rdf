import { PropertyPathEvaluator } from "../property-path-evaluator";

/**
 * A part of a template: literal text or a slot.
 */
export type IriTemplatePart =
    | { readonly kind: 'text'; readonly text: string }
    | {
        readonly kind: 'path';
        readonly source: string;
        readonly path: PropertyPathEvaluator;
        readonly language?: string;
        readonly transforms: readonly string[];
        /**
         * Whether the path starts with `rdf:type`, so that the type rule chooses the type it reads.
         */
        readonly readsType: boolean;
        /**
         * The steps after `rdf:type`, if the path reads the type and goes on.
         */
        readonly pathAfterType?: PropertyPathEvaluator;
    }
    | {
        readonly kind: 'this';
        readonly transforms: readonly string[];
    }
    | { readonly kind: 'counter'; readonly width: number }
    | { readonly kind: 'uuid' }
    | { readonly kind: 'ulid' }
    | { readonly kind: 'prefix'; readonly prefix: string }
    | { readonly kind: 'base' };
