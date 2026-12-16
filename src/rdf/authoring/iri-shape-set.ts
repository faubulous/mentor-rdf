import { RDF } from "../../ontologies";
import { IriShape } from "./iri-shape";
import { IriShapeMatch } from "./iri-shape-match";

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
     * Create a function that finds the shape naming a resource by its types. A shape applies when
     * it targets one of the types or one of their super classes. Of those, the shapes with the most
     * specific target classes win: a target class loses to each of its subclasses. Target classes
     * that are not related, or that are equivalent through a cycle, are equally specific. The class
     * hierarchy is read once per class for the life of the function, so create one per run over a
     * document and class hierarchy.
     * @param getSuperClasses Gives the direct super classes of a class.
     * @returns The function: the shape for the IRIs of the types of a resource, the shapes that
     * apply equally, or `undefined` when none does.
     */
    createMatcher(getSuperClasses: (classIri: string) => Iterable<string>): (types: readonly string[]) => IriShapeMatch | undefined {
        const ancestorsByTarget = new Map<string, ReadonlySet<string>>();
        const matchesByType = new Map<string, { targets: readonly string[]; match: IriShapeMatch | undefined }>();

        const getAncestors = (targetClass: string): ReadonlySet<string> => {
            let ancestors = ancestorsByTarget.get(targetClass);

            if (!ancestors) {
                ancestors = IriShapeSet._getAncestors(targetClass, getSuperClasses);
                ancestorsByTarget.set(targetClass, ancestors);
            }

            return ancestors;
        };

        const matchType = (type: string) => {
            let typeMatch = matchesByType.get(type);

            if (!typeMatch) {
                const reached = this._getNearestTargets(type, getSuperClasses, getAncestors);
                const targets = IriShapeSet._getMostSpecific(reached, getAncestors);

                typeMatch = { targets, match: this._getMatch(targets) };
                matchesByType.set(type, typeMatch);
            }

            return typeMatch;
        };

        return types => {
            if (types.length === 1) {
                return matchType(types[0]).match;
            }

            const targets = new Set(types.flatMap(type => matchType(type).targets));

            return this._getMatch(IriShapeSet._getMostSpecific([...targets], getAncestors));
        };
    }

    /**
     * Find the target classes nearest to a class: the class itself or the super classes reached
     * without passing another target class, since the classes above a target class are less
     * specific than it. The target classes equivalent to those, through a cycle, are added.
     * @param classIri The class.
     * @param getSuperClasses Gives the direct super classes of a class.
     * @param getAncestors Gives the direct and indirect super classes of a target class.
     * @returns The target classes, each once.
     */
    private _getNearestTargets(classIri: string, getSuperClasses: (classIri: string) => Iterable<string>, getAncestors: (targetClass: string) => ReadonlySet<string>): string[] {
        const visited = new Set<string>([classIri]);
        const pending = [classIri];
        const targets = new Set<string>();

        while (pending.length > 0) {
            const current = pending.pop()!;

            if (this._shapesByClass.has(current)) {
                targets.add(current);

                continue;
            }

            for (const superClass of getSuperClasses(current)) {
                if (!visited.has(superClass)) {
                    visited.add(superClass);
                    pending.push(superClass);
                }
            }
        }

        for (const target of [...targets]) {
            for (const ancestor of getAncestors(target)) {
                if (this._shapesByClass.has(ancestor) && getAncestors(ancestor).has(target)) {
                    targets.add(ancestor);
                }
            }
        }

        return [...targets];
    }

    /**
     * Get the result of a match: the one shape that targets the classes, or the shapes that apply
     * equally.
     * @param targets The most specific target classes that apply to a resource.
     * @returns The result, or `undefined` when no class is targeted.
     */
    private _getMatch(targets: readonly string[]): IriShapeMatch | undefined {
        const shapes = [...new Set(targets.flatMap(target => this._shapesByClass.get(target) ?? []))];

        if (shapes.length === 0) {
            return undefined;
        }

        return shapes.length === 1 ? { kind: 'shape', shape: shapes[0] } : { kind: 'conflict', shapes };
    }

    /**
     * Get the classes that no other class of a list is more specific than: those that are not a
     * super class of another class of the list, unless that class is also a super class of them.
     * @param classes The classes, each once.
     * @param getAncestors Gives the direct and indirect super classes of a class of the list.
     * @returns The most specific classes, in the order of the list.
     */
    private static _getMostSpecific(classes: readonly string[], getAncestors: (classIri: string) => ReadonlySet<string>): string[] {
        if (classes.length < 2) {
            return [...classes];
        }

        return classes.filter(general => !classes.some(specific => specific !== general
            && getAncestors(specific).has(general)
            && !getAncestors(general).has(specific)));
    }

    /**
     * Get the direct and indirect super classes of a class. The class is among them only when it is
     * its own super class through a cycle.
     * @param classIri The class.
     * @param getSuperClasses Gives the direct super classes of a class.
     * @returns The super classes.
     */
    private static _getAncestors(classIri: string, getSuperClasses: (classIri: string) => Iterable<string>): ReadonlySet<string> {
        const ancestors = new Set<string>();
        const pending = [classIri];

        while (pending.length > 0) {
            for (const superClass of getSuperClasses(pending.pop()!)) {
                if (!ancestors.has(superClass)) {
                    ancestors.add(superClass);
                    pending.push(superClass);
                }
            }
        }

        return ancestors;
    }
}
