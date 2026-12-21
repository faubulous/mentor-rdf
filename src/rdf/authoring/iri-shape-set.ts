import { RDF } from "../../ontologies";
import { ClassAncestry } from "./class-ancestry";
import { IriShape } from "./iri-shape";
import { IriShapeMatch } from "./iri-shape-match";
import { IriTemplate } from "./iri-template";
import { TargetClassIndex } from "./target-class-index";
import { TargetClassMatch } from "./target-class-match";
import { ValueShape } from "./value-shape";

/**
 * The IRI and value shapes that apply to a document, and which of them names a resource or makes
 * the value of one of its properties.
 */
export class IriShapeSet {
    /**
     * The IRI shapes.
     */
    readonly shapes: readonly IriShape[];

    /**
     * The value shapes.
     */
    readonly valueShapes: readonly ValueShape[];

    /**
     * The IRIs of the predicates the shapes read: `rdf:type`, which tells the shape of a resource,
     * the predicate of every step of the paths in their templates, and the paths of the value
     * shapes. An index over the statements of a document with these predicates is enough to
     * validate it.
     */
    readonly predicates: ReadonlySet<string>;

    /**
     * The IRI shapes by the classes they target.
     */
    private readonly _iriShapeTargets: TargetClassIndex<IriShape>;

    /**
     * The value shapes by their path, and by the classes they target.
     */
    private readonly _valueShapeTargets = new Map<string, TargetClassIndex<ValueShape>>();

    /**
     * Create a set of shapes.
     * @param shapes The IRI shapes.
     * @param valueShapes The value shapes.
     */
    constructor(shapes: readonly IriShape[], valueShapes: readonly ValueShape[] = []) {
        this.shapes = shapes;
        this.valueShapes = valueShapes;
        this.predicates = IriShapeSet._getPredicates(shapes, valueShapes);
        this._iriShapeTargets = new TargetClassIndex(shapes, shape => shape.targetClasses);

        const valueShapesByPath = new Map<string, ValueShape[]>();

        for (const shape of valueShapes) {
            valueShapesByPath.set(shape.path, [...valueShapesByPath.get(shape.path) ?? [], shape]);
        }

        for (const [path, pathShapes] of valueShapesByPath) {
            this._valueShapeTargets.set(path, new TargetClassIndex(pathShapes, shape => shape.targetClasses));
        }
    }

    /**
     * Indicate whether the set holds no shapes, so that nothing needs to be validated.
     */
    get isEmpty(): boolean {
        return this.shapes.length === 0 && this.valueShapes.length === 0;
    }

    /**
     * Collect the predicates the shapes read, see {@link predicates}.
     * @param shapes The IRI shapes.
     * @param valueShapes The value shapes.
     * @returns The IRIs of the predicates, `rdf:type` first.
     */
    private static _getPredicates(shapes: readonly IriShape[], valueShapes: readonly ValueShape[]): ReadonlySet<string> {
        const predicates = new Set<string>([RDF.type]);
        const templates: IriTemplate[] = [];

        for (const shape of shapes) {
            templates.push(shape.localPart);

            if (shape.namespace?.kind === 'template') {
                templates.push(shape.namespace.template);
            }
        }

        for (const shape of valueShapes) {
            predicates.add(shape.path);
            templates.push(shape.lexicalForm);
        }

        for (const part of templates.flatMap(template => template.parts)) {
            if (part.kind === 'path') {
                part.path.steps.forEach(step => predicates.add(step.predicate));
            }
        }

        return predicates;
    }

    /**
     * Create a function that finds the IRI shape naming a resource by its types; see
     * {@link TargetClassIndex.createMatcher}. Create one per run over a document and class
     * hierarchy.
     * @param classes The class hierarchy: its ancestry, or a function that gives the direct super
     * classes of a class.
     * @returns The function: the shape for the IRIs of the types of a resource, the shapes that
     * apply equally, or `undefined` when none does.
     */
    createMatcher(classes: ClassAncestry | ((classIri: string) => Iterable<string>)): (types: readonly string[]) => IriShapeMatch | undefined {
        return this._iriShapeTargets.createMatcher(classes instanceof ClassAncestry ? classes : new ClassAncestry(classes));
    }

    /**
     * Create a function that finds the value shapes making the values of the properties of a
     * resource by its types: per path, the shape whose node shape has the most specific target
     * class. Create one per run over a document and class hierarchy.
     * @param ancestry The class hierarchy.
     * @returns The function: per path that a value shape applies to, the shape, or the shapes that
     * apply equally.
     */
    createValueMatcher(ancestry: ClassAncestry): (types: readonly string[]) => TargetClassMatch<ValueShape>[] {
        const matchers = [...this._valueShapeTargets.values()].map(targets => targets.createMatcher(ancestry));

        return types => {
            const matches: TargetClassMatch<ValueShape>[] = [];

            for (const match of matchers) {
                const matched = match(types);

                if (matched) {
                    matches.push(matched);
                }
            }

            return matches;
        };
    }
}
