/**
 * Why a template could not be evaluated: a slot without a value, or with several, or a prefix the
 * document does not declare for `{prefix:ex}`.
 */
export type IriTemplateFailureReason =
    | { readonly kind: 'pending'; readonly slot: string }
    | { readonly kind: 'undeclared-prefix'; readonly prefix: string }
    | { readonly kind: 'ambiguous'; readonly slot: string; readonly values: readonly string[] };
