/**
 * The "+ Add" menu: one button for all the item lists of a dimension, sliders
 * included, opening a list of what can be added, in named groups.
 *
 * Each item list registers an entry with the menu of its container
 * (item-list.ts); `mountAddMenu` puts the button where it should be. The menu
 * opens in the flow of the panel, so the scrolling panel never clips it.
 */

export interface AddEntry {
  /** The heading it is listed under. */
  group: string;
  label: string;
  /** What it adds, for example "y = f(x)" or "area under a curve". */
  example: string;
  /** What the list calls the item; marks the entry in the DOM. */
  noun: string;
  /** Whether it can be added now, asked when the menu opens; left out, always. */
  enabled?(): boolean;
  run(): void;
}

export interface AddMenu {
  readonly root: HTMLElement;
  /** The "+ Add" button. */
  readonly button: HTMLButtonElement;
  /** Adds an entry at the end of its group. Returns a function that removes it. */
  register(entry: AddEntry): () => void;
  /** Adds what the entry of `noun` adds, as if it were chosen in the menu. */
  run(noun: string): void;
}

const menus = new WeakMap<HTMLElement, AddMenu>();

/** The menu the lists in `container` register with. It is not shown until `mountAddMenu` places it. */
export function addMenuFor(container: HTMLElement): AddMenu {
  let menu = menus.get(container);
  if (!menu) {
    menu = createAddMenu(container.ownerDocument);
    menus.set(container, menu);
  }
  return menu;
}

/** Appends the menu of `container`'s lists to `host` (default: below the lists). Returns a function that removes it. */
export function mountAddMenu(container: HTMLElement, host = container): () => void {
  const menu = addMenuFor(container);
  host.append(menu.root);
  return () => menu.root.remove();
}

let count = 0;

function createAddMenu(doc: Document): AddMenu {
  const id = `add-menu-${++count}`;
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string) => {
    const node = doc.createElement(tag);
    node.className = className;
    return node;
  };

  const root = make("div", "add-menu");
  const button = make("button", "fn-add add-button");
  button.type = "button";
  button.textContent = "+ Add";
  button.setAttribute("aria-haspopup", "menu");
  button.setAttribute("aria-expanded", "false");
  button.setAttribute("aria-controls", id);
  const popup = make("div", "add-popup");
  popup.id = id;
  popup.setAttribute("role", "menu");
  popup.setAttribute("aria-label", "Add to the graph");
  popup.hidden = true;
  root.append(button, popup);

  const groups = new Map<string, HTMLElement>();
  const checks = new Map<HTMLButtonElement, () => boolean>();
  const entries = () => [...popup.querySelectorAll<HTMLButtonElement>(".add-entry:not(:disabled)")];

  function open(last = false): void {
    for (const [item, enabled] of checks) item.disabled = !enabled();
    popup.hidden = false;
    button.setAttribute("aria-expanded", "true");
    doc.addEventListener("pointerdown", onOutside);
    const all = entries();
    // The whole menu first, so the focus does not leave part of it out of sight.
    popup.scrollIntoView?.({ block: "nearest" });
    all[last ? all.length - 1 : 0]?.focus();
  }

  function close(): void {
    popup.hidden = true;
    button.setAttribute("aria-expanded", "false");
    doc.removeEventListener("pointerdown", onOutside);
  }

  const onOutside = (e: Event) => {
    if (!root.contains(e.target as Node)) close();
  };

  button.addEventListener("click", () => (popup.hidden ? open() : close()));
  button.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    e.stopPropagation(); // or the menu would move on from where it just opened
    open(e.key === "ArrowUp");
  });

  root.addEventListener("keydown", (e) => {
    if (popup.hidden) return;
    if (e.key === "Escape") {
      e.preventDefault();
      close();
      button.focus();
      return;
    }
    if (e.key === "Tab") return close();
    const all = entries();
    const at = all.indexOf(doc.activeElement as HTMLButtonElement);
    const to =
      e.key === "ArrowDown" ? (at + 1) % all.length
      : e.key === "ArrowUp" ? (at <= 0 ? all.length : at) - 1
      : e.key === "Home" ? 0
      : e.key === "End" ? all.length - 1
      : null;
    if (to === null) return;
    e.preventDefault();
    all[to]?.focus();
  });

  function groupFor(name: string): HTMLElement {
    let group = groups.get(name);
    if (!group) {
      group = make("div", "add-group");
      group.setAttribute("role", "group");
      group.setAttribute("aria-label", name);
      const heading = make("div", "add-heading");
      heading.textContent = name;
      heading.setAttribute("aria-hidden", "true");
      group.append(heading);
      popup.append(group);
      groups.set(name, group);
    }
    return group;
  }

  function register(entry: AddEntry): () => void {
    const item = make("button", "add-entry");
    item.type = "button";
    item.tabIndex = -1;
    item.setAttribute("role", "menuitem");
    item.dataset.add = entry.noun;
    const label = make("span", "add-label");
    label.textContent = entry.label;
    item.append(label);
    const example = make("span", "add-example");
    example.textContent = entry.example;
    item.append(example);
    item.addEventListener("click", () => {
      close();
      entry.run();
    });
    if (entry.enabled) checks.set(item, entry.enabled);
    const group = groupFor(entry.group);
    group.append(item);
    return () => {
      item.remove();
      checks.delete(item);
      if (!group.querySelector(".add-entry")) {
        group.remove();
        groups.delete(entry.group);
      }
    };
  }

  function run(noun: string): void {
    popup.querySelector<HTMLButtonElement>(`[data-add="${noun}"]`)?.click();
  }

  return { root, button, register, run };
}
