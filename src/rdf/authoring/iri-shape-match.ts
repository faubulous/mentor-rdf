import { IriShape } from "./iri-shape";
import { TargetClassMatch } from "./target-class-match";

/**
 * The IRI shape a resource is named by, or the shapes that apply equally.
 */
export type IriShapeMatch = TargetClassMatch<IriShape>;
