import { RDF } from "../../ontologies";
import { IriShape } from "./iri-shape";

/**
 * The IRI shape a resource is named by, or the shapes that apply equally.
 */
export type IriShapeMatch = { readonly kind: 'shape'; readonly shape: IriShape } | { readonly kind: 'conflict'; readonly shapes: readonly IriShape[] };

/**
 * The IRI shapes that apply nearest to a class: how many `rdfs:subClassOf` steps away their target
 * class is, and the shapes there.
 */
interface ClassMatch {
    /**
     * The number of steps from the class up to the target class; 0 when the class is targeted itself.
     */
    readonly distance: number;

    /**
     * The shapes that target a class at that distance.
     */
    readonly shapes: ReadonlySet<IriShape>;
}

/**
 * The IRI shapes of the profiles that apply to a document, and which of them names a resource.
 */
export class IriShapeSet {
    /**
     * The shapes.
     */
    readonly shapes: readonly IriShape[];

    /**
     * The IRIs of the predicates the shapes read: `rdf:type`, which tells the shape of a resource,
     * and the predicate of every step of the paths in their templates. An index over the statements
     * of a document with these predicates is enough to validate it.
     */
    readonly predicates: ReadonlySet<string>;

    /**
     * The shapes by the classes they target.
     */
    private readonly _shapesByClass = new Map<string, IriShape[]>();

    /**
     * Create a set of shapes.
     * @param shapes The shapes.
     */
    constructor(shapes: readonly IriShape[]) {
        this.shapes = shapes;
        this.predicates = IriShapeSet._getPredicates(shapes);

        for (const shape of shapes) {
            for (const targetClass of shape.targetClasses) {
                const targeting = this._shapesByClass.get(targetClass);

                if (targeting) {
                    targeting.push(shape);
                } else {
                    this._shapesByClass.set(targetClass, [shape]);
                }
            }
        }
    }

    /**
     * Indicate whether the set holds no shapes, so that nothing needs to be validated.
     */
    get isEmpty(): boolean {
        return this.shapes.length === 0;
    }

    /**
     * Collect the predicates the templates of shapes read, see {@link predicates}.
     * @param shapes The shapes.
     * @returns The IRIs of the predicates, `rdf:type` first.
     */
    private static _getPredicates(shapes: readonly IriShape[]): ReadonlySet<string> {
        const predicates = new Set<string>([RDF.type]);

        for (const shape of shapes) {
            const templates = shape.namespace?.kind === 'template' ? [shape.localPart, shape.namespace.template] : [shape.localPart];

            for (const part of templates.flatMap(template => template.parts)) {
                if (part.kind === 'path') {
                    part.path.steps.forEach(step => predicates.add(step.predicate));
                }
            }
        }

        return predicates;
    }

    /**
     * Create a function that finds the shape naming a resource by its types. The shape whose target
     * class is nearest to one of the types wins: the type itself, then its super classes step by
     * step. The results per class are kept for the life of the function, so create one per run over
     * a document and class hierarchy.
     * @param getSuperClasses Gives the direct super classes of a class.
     * @returns The function: the shape for the IRIs of the types of a resource, the shapes that
     * apply equally, or `undefined` when none does.
     */
    createMatcher(getSuperClasses: (classIri: string) => Iterable<string>): (types: readonly string[]) => IriShapeMatch | undefined {
        const known = new Map<string, ClassMatch | undefined>();
        // Matches combined from types at an equal distance are new objects each time; a weak map
        // lets their results go with them.
        const results = new WeakMap<ClassMatch, IriShapeMatch>();

        return types => {
            let nearest: ClassMatch | undefined;

            for (const type of types) {
                if (!known.has(type)) {
                    known.set(type, this._matchClass(type, getSuperClasses));
                }

                nearest = IriShapeSet._getNearer(nearest, known.get(type));
            }

            if (!nearest) {
                return undefined;
            }

            let result = results.get(nearest);

            if (!result) {
                result = IriShapeSet._getMatch(nearest);
                results.set(nearest, result);
            }

            return result;
        };
    }

    /**
     * Get the result of a match: its one shape, or the shapes that apply equally.
     * @param match The match.
     * @returns The result.
     */
    private static _getMatch(match: ClassMatch): IriShapeMatch {
        const shapes = [...match.shapes];

        return shapes.length === 1 ? { kind: 'shape', shape: shapes[0] } : { kind: 'conflict', shapes };
    }

    /**
     * Find the shapes nearest to a class by walking up its super classes level by level.
     * @param classIri The class.
     * @param getSuperClasses Gives the direct super classes of a class.
     * @returns The nearest shapes, or `undefined` when no shape targets the class or its ancestors.
     */
    private _matchClass(classIri: string, getSuperClasses: (classIri: string) => Iterable<string>): ClassMatch | undefined {
        const visited = new Set<string>([classIri]);
        let level = [classIri];

        for (let distance = 0; level.length > 0; distance++) {
            const shapes = new Set(level.flatMap(levelClass => this._shapesByClass.get(levelClass) ?? []));

            if (shapes.size > 0) {
                return { distance, shapes };
            }

            const next: string[] = [];

            for (const levelClass of level) {
                for (const superClass of getSuperClasses(levelClass)) {
                    if (!visited.has(superClass)) {
                        visited.add(superClass);
                        next.push(superClass);
                    }
                }
            }

            level = next;
        }

        return undefined;
    }

    /**
     * Combine two matches: the nearer one, or the shapes of both at an equal distance.
     * @param first A match.
     * @param second Another match.
     * @returns The combined match.
     */
    private static _getNearer(first: ClassMatch | undefined, second: ClassMatch | undefined): ClassMatch | undefined {
        if (!first || !second) {
            return first ?? second;
        }

        if (first.distance !== second.distance) {
            return first.distance < second.distance ? first : second;
        }

        return { distance: first.distance, shapes: new Set([...first.shapes, ...second.shapes]) };
    }
}
