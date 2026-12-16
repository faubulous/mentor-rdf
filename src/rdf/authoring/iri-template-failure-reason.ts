/**
 * Why a template could not be evaluated: a slot without a value, or with several.
 */
export type IriTemplateFailureReason =
    | { readonly kind: 'pending'; readonly slot: string }
    | { readonly kind: 'ambiguous'; readonly slot: string; readonly values: readonly string[] };
