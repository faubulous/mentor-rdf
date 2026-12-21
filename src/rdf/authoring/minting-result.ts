import { IriGenerationResult } from "./iri-generation-result";
import { MintedValue } from "./minted-value";

/**
 * What minting a resource makes: its IRI and the values of its properties that have none yet, to
 * be written together.
 */
export interface MintingResult {
    /**
     * The IRI, or why it cannot be made; `undefined` when no IRI shape names the resource.
     */
    readonly iri?: IriGenerationResult;

    /**
     * The values made for the properties without a value, or why they cannot be made, in the order
     * they were made.
     */
    readonly values: readonly MintedValue[];
}
