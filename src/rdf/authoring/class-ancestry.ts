import * as rdfjs from "@rdfjs/types";

/**
 * The super classes of classes, read through a function once per class and kept, and the
 * specificity of classes that follows from them. Create one per run over a document and class
 * hierarchy: it does not notice when the hierarchy changes.
 */
export class ClassAncestry {
    /**
     * Gives the direct super classes of a class.
     */
    private readonly _getSuperClasses: (classIri: string) => Iterable<string>;

    /**
     * The direct and indirect super classes of each class read so far.
     */
    private readonly _ancestorsByClass = new Map<string, ReadonlySet<string>>();

    /**
     * Create the ancestry of a class hierarchy.
     * @param getSuperClasses Gives the direct super classes of a class; by default none, so that
     * every class only stands for itself.
     */
    constructor(getSuperClasses: (classIri: string) => Iterable<string> = () => []) {
        this._getSuperClasses = getSuperClasses;
    }

    /**
     * Get the direct super classes of a class.
     * @param classIri The class.
     * @returns The super classes, as the hierarchy gives them.
     */
    getSuperClasses(classIri: string): Iterable<string> {
        return this._getSuperClasses(classIri);
    }

    /**
     * Get the direct and indirect super classes of a class. The class is among them only when it is
     * its own super class through a cycle.
     * @param classIri The class.
     * @returns The super classes.
     */
    getAncestors(classIri: string): ReadonlySet<string> {
        let ancestors = this._ancestorsByClass.get(classIri);

        if (!ancestors) {
            ancestors = this._readAncestors(classIri);
            this._ancestorsByClass.set(classIri, ancestors);
        }

        return ancestors;
    }

    /**
     * Indicate whether a class is one of some classes or a subclass of one of them.
     * @param classIri The class.
     * @param classes The classes.
     * @returns `true` when the class falls under one of them.
     */
    fallsUnder(classIri: string, classes: ReadonlySet<string>): boolean {
        if (classes.has(classIri)) {
            return true;
        }

        for (const ancestor of this.getAncestors(classIri)) {
            if (classes.has(ancestor)) {
                return true;
            }
        }

        return false;
    }

    /**
     * Get the classes that no other class of a list is more specific than: those that are not a
     * super class of another class of the list, unless that class is also a super class of them.
     * Classes that are not related, or that are equivalent through a cycle, are equally specific.
     * @param classes The classes, each once.
     * @returns The most specific classes, in the order of the list.
     */
    getMostSpecific(classes: readonly string[]): string[] {
        if (classes.length < 2) {
            return [...classes];
        }

        return classes.filter(general => !classes.some(specific => specific !== general
            && this.getAncestors(specific).has(general)
            && !this.getAncestors(general).has(specific)));
    }

    /**
     * Apply the type rule to the types of a resource that shapes name: the most specific of the
     * target classes the types fall under tell which node shapes named the resource; types outside
     * the targets of those node shapes are dropped, and of the rest the most specific are kept.
     * @param types The types of the resource.
     * @param targetClassesByNodeShape The target classes of each node shape that may name it.
     * @returns The one type to read, several when they are equally specific, or none.
     */
    selectTypes(types: readonly rdfjs.Term[], targetClassesByNodeShape: Iterable<readonly string[]>): rdfjs.Term[] {
        const groups = [...targetClassesByNodeShape];
        const classes = types.filter(type => type.termType === 'NamedNode');
        const targets = [...new Set(groups.flat())];
        const reached = targets.filter(target => classes.some(type => type.value === target || this.getAncestors(type.value).has(target)));
        const matched = new Set(this.getMostSpecific(reached));
        const allowed = new Set<string>();

        for (const group of groups) {
            if (group.some(target => matched.has(target))) {
                group.forEach(target => allowed.add(target));
            }
        }

        const kept = classes.filter(type => this.fallsUnder(type.value, allowed));
        const mostSpecific = new Set(this.getMostSpecific([...new Set(kept.map(type => type.value))]));

        // Each most specific type once, as the resource first states it.
        return kept.filter(type => mostSpecific.delete(type.value));
    }

    /**
     * Walk the hierarchy up from a class.
     * @param classIri The class.
     * @returns Its direct and indirect super classes.
     */
    private _readAncestors(classIri: string): ReadonlySet<string> {
        const ancestors = new Set<string>();
        const pending = [classIri];

        while (pending.length > 0) {
            for (const superClass of this._getSuperClasses(pending.pop()!)) {
                if (!ancestors.has(superClass)) {
                    ancestors.add(superClass);
                    pending.push(superClass);
                }
            }
        }

        return ancestors;
    }
}
