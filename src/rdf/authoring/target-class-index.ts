import { ClassAncestry } from "./class-ancestry";
import { TargetClassMatch } from "./target-class-match";

/**
 * Shapes by the classes they target, and which of them applies to a resource by its types: the
 * shapes with the most specific target classes win, as for SHACL's `sh:targetClass`.
 */
export class TargetClassIndex<T> {
    /**
     * The shapes by the classes they target.
     */
    private readonly _shapesByClass = new Map<string, T[]>();

    /**
     * Create an index of shapes.
     * @param shapes The shapes.
     * @param getTargetClasses Gives the classes a shape targets.
     */
    constructor(shapes: readonly T[], getTargetClasses: (shape: T) => readonly string[]) {
        for (const shape of shapes) {
            for (const targetClass of getTargetClasses(shape)) {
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
     * Create a function that finds the shape for a resource by its types. A shape applies when it
     * targets one of the types or one of their super classes. Of those, the shapes with the most
     * specific target classes win: a target class loses to each of its subclasses. Target classes
     * that are not related, or that are equivalent through a cycle, are equally specific. The
     * function keeps what it found per type, so create one per run over a document and class
     * hierarchy.
     * @param ancestry The class hierarchy.
     * @returns The function: the shape for the types of a resource, the shapes that apply equally,
     * or `undefined` when none does.
     */
    createMatcher(ancestry: ClassAncestry): (types: readonly string[]) => TargetClassMatch<T> | undefined {
        const matchesByType = new Map<string, { targets: readonly string[]; match: TargetClassMatch<T> | undefined }>();

        const matchType = (type: string) => {
            let typeMatch = matchesByType.get(type);

            if (!typeMatch) {
                const targets = ancestry.getMostSpecific(this._getNearestTargets(type, ancestry));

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

            return this._getMatch(ancestry.getMostSpecific([...targets]));
        };
    }

    /**
     * Find the target classes nearest to a class: the class itself or the super classes reached
     * without passing another target class, since the classes above a target class are less
     * specific than it. The target classes equivalent to those, through a cycle, are added.
     * @param classIri The class.
     * @param ancestry The class hierarchy.
     * @returns The target classes, each once.
     */
    private _getNearestTargets(classIri: string, ancestry: ClassAncestry): string[] {
        const visited = new Set<string>([classIri]);
        const pending = [classIri];
        const targets = new Set<string>();

        while (pending.length > 0) {
            const current = pending.pop()!;

            if (this._shapesByClass.has(current)) {
                targets.add(current);

                continue;
            }

            for (const superClass of ancestry.getSuperClasses(current)) {
                if (!visited.has(superClass)) {
                    visited.add(superClass);
                    pending.push(superClass);
                }
            }
        }

        for (const target of [...targets]) {
            for (const ancestor of ancestry.getAncestors(target)) {
                if (this._shapesByClass.has(ancestor) && ancestry.getAncestors(ancestor).has(target)) {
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
    private _getMatch(targets: readonly string[]): TargetClassMatch<T> | undefined {
        const shapes = [...new Set(targets.flatMap(target => this._shapesByClass.get(target) ?? []))];

        if (shapes.length === 0) {
            return undefined;
        }

        return shapes.length === 1 ? { kind: 'shape', shape: shapes[0] } : { kind: 'conflict', shapes };
    }
}
