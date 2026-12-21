import { ValueGenerationResult } from "./value-generation-result";
import { ValueShape } from "./value-shape";

/**
 * A value made for a property of a resource being minted, or why it cannot be made.
 */
export interface MintedValue {
    /**
     * The value shape that makes the value; its `path` is the property.
     */
    readonly shape: ValueShape;

    /**
     * The value, or why it cannot be made.
     */
    readonly result: ValueGenerationResult;
}
