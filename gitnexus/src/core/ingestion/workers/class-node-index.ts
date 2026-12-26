import {
  FUNCTION_NODE_TYPES,
  LOCAL_SCOPE_BODY_NODE_TYPES,
  type SyntaxNode,
} from '../utils/ast-helpers.js';
import type { LanguageProvider } from '../language-provider.js';

export interface ClassNodeIndex {
  /** First type declaration (DFS order) per bare name. */
  readonly byName: Map<string, SyntaxNode>;
  /** First type declaration per provider-qualified name, with its DFS order. */
  readonly byQualified: Map<string, { readonly node: SyntaxNode; readonly order: number }>;
}

const CLASS_SPECIFIER_TYPES = new Set(['class_specifier', 'struct_specifier']);
const classNodeIndexByTree = new WeakMap<object, ClassNodeIndex>();

/**
 * Each provider's type declarations outside executable bodies, including inside
 * namespace/template/nested-type containers. Built once per tree, so each
 * out-of-line method is a map lookup rather than a walk of the whole file.
 */
export function classNodeIndex(root: SyntaxNode, provider?: LanguageProvider): ClassNodeIndex {
  const treeKey = root.tree as object;
  const cached = classNodeIndexByTree.get(treeKey);
  if (cached) return cached;
  const index: ClassNodeIndex = { byName: new Map(), byQualified: new Map() };
  const extractor = provider?.classExtractor;
  let order = 0;
  const visit = (parent: SyntaxNode): void => {
    for (const child of parent.namedChildren) {
      const name =
        (extractor?.isTypeDeclaration(child) ?? CLASS_SPECIFIER_TYPES.has(child.type))
          ? child.childForFieldName('name')?.text
          : undefined;
      if (name) {
        if (!index.byName.has(name)) index.byName.set(name, child);
        const qualified = extractor?.extractQualifiedName(child, name) ?? name;
        if (!index.byQualified.has(qualified)) {
          index.byQualified.set(qualified, { node: child, order: order++ });
        }
      }
      if (
        !FUNCTION_NODE_TYPES.has(child.type) &&
        !LOCAL_SCOPE_BODY_NODE_TYPES.has(child.type) &&
        child.namedChildCount > 0
      ) {
        visit(child);
      }
    }
  };
  visit(root);
  classNodeIndexByTree.set(treeKey, index);
  return index;
}
