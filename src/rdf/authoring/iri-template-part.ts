import { PropertyPathEvaluator } from "../property-path-evaluator";

/**
 * A part of a template: literal text or a slot.
 */
export type IriTemplatePart =
    | { readonly kind: 'text'; readonly text: string }
    | { readonly kind: 'path'; readonly source: string; readonly path: PropertyPathEvaluator; readonly language?: string; readonly transforms: readonly string[] }
    | { readonly kind: 'counter'; readonly width: number }
    | { readonly kind: 'uuid' }
    | { readonly kind: 'ulid' }
    | { readonly kind: 'prefix'; readonly prefix: string }
    | { readonly kind: 'base' };
