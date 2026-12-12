import { mountAddMenu } from "./add-menu.js";

/** Picks the entry of `noun` in the "+ Add" menu of the lists mounted into `container`. */
export function chooseAdd(container: HTMLElement, noun: string): void {
  mountAddMenu(container);
  container.querySelector<HTMLButtonElement>(`[data-add="${noun}"]`)!.click();
}
