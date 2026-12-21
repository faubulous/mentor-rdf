import * as rdfjs from "@rdfjs/types";
import { IriShapeProblem } from "./iri-shape-problem";
import { IriTemplate } from "./iri-template";
import { IriTemplateKind } from "./iri-template-kind";
import { IriTemplateSyntaxError } from "./iri-template-syntax-error";

/**
 * Reads the templates of IRI shapes and value shapes, and reports a template that cannot be parsed
 * as a problem at the value and the text that cannot be parsed.
 */
export class IriTemplateReader {
    /**
     * Read the template a shape gives as the value of a property.
     * @param value The value: a literal with the text of the template.
     * @param path The property the shape gives the template by, such as `mint:localPart`.
     * @param kind What the template makes.
     * @param prefixes The namespaces of the prefixes declared where the shapes are written.
     * @param focusNode The shape the problem is reported for.
     * @param problems The problems found, to add to.
     * @returns The template, or `undefined` when it cannot be parsed.
     */
    static read(value: rdfjs.Term, path: string, kind: IriTemplateKind, prefixes: Readonly<Record<string, string>>, focusNode: string, problems: IriShapeProblem[]): IriTemplate | undefined {
        try {
            return IriTemplate.parse(value.value, kind, prefixes);
        } catch (error) {
            if (error instanceof IriTemplateSyntaxError) {
                problems.push({ code: 'InvalidIriTemplate', focusNode, path, value, start: error.start, end: error.end, message: error.message });

                return undefined;
            }

            throw error;
        }
    }
}
