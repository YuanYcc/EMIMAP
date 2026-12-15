import { parseDocument } from "htmlparser2";
import {
  hasChildren,
  isTag,
  isText,
  type Element,
  type ParentNode,
} from "domhandler";

// Only fixed formats are supported. No CSS expressions or executable content are needed.
// Inspect structural limits before walking subtrees, including malformed publisher markup.
export function publicDocument(source: string, xmlMode = false) {
  if (source.length > 2 * 1024 * 1024) throw new Error("source too large");
  if (xmlMode && /<!DOCTYPE|<!ENTITY/i.test(source))
    throw new Error("unexpected feed");
  const root = parseDocument(source, { xmlMode });
  let nodes = 0;
  function inspect(parent: ParentNode, depth: number) {
    if (depth > 128) throw new Error("document too deep");
    for (const node of parent.children) {
      if (++nodes > 150000) throw new Error("document too large");
      if (hasChildren(node)) inspect(node, depth + 1);
    }
  }
  inspect(root, 0);
  return root;
}

type Check = (el: Element) => boolean;
export const hasClass =
  (name: string): Check =>
  (el) =>
    el.attribs.class?.split(/\s+/).includes(name) ?? false;
export const named =
  (tag: string): Check =>
  (el) =>
    el.name === tag;
export const externalLink: Check = (el) =>
  el.name === "a" && hasClass("external")(el);
export const direct = (root: ParentNode, match: Check) =>
  root.children.filter(isTag).filter(match);

export function find(root: ParentNode, match: Check, limit = 10000) {
  const result: Element[] = [];
  function walk(parent: ParentNode) {
    for (const child of parent.children) {
      if (result.length >= limit) return;
      if (!isTag(child) || child.name === "script" || child.name === "style")
        continue;
      if (match(child)) result.push(child);
      walk(child);
    }
  }
  walk(root);
  return result;
}

export function content(
  root: ParentNode | undefined,
  omit?: (el: Element, direct: boolean) => boolean,
) {
  if (!root) return "";
  const chunks: string[] = [];
  function read(parent: ParentNode) {
    for (const node of parent.children) {
      if (isText(node)) {
        chunks.push(node.data);
        continue;
      }
      if (
        isTag(node) &&
        (node.name === "script" ||
          node.name === "style" ||
          omit?.(node, parent === root))
      )
        continue;
      if (hasChildren(node)) read(node);
    }
  }
  read(root);
  return chunks.join("");
}

export function followingLists(heading: Element) {
  const items: Element[] = [];
  for (let part = heading.next; part && items.length < 100; part = part.next) {
    if (!isTag(part)) continue;
    if (hasClass("mw-heading2")(part)) break;
    if (part.name === "ul")
      items.push(...direct(part, named("li")).slice(0, 100 - items.length));
  }
  return items;
}
