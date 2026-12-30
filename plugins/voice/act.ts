// Presses and types on the page as a person would.
import { nameOf } from "./page.ts";
import { weighty } from "./steps.ts";

export type Weight = "free" | "confirm" | "never";

/** What asks a person to decide: answered in its own card after a spoken confirm, never by a press of the operator's. */
const REQUESTS = "[data-reveal-border],[data-coding-inbox-detail],[data-voice-request]";

/** What changes a setting by a press alone, and what sends a form. */
const SETS =
	'[role="switch"],[role="checkbox"],[role="radio"],[role="menuitemradio"],[role="menuitemcheckbox"],input[type="checkbox"],input[type="radio"],[type="submit"]:not([data-composer-send])';
const FILLS = '[role="option"],input,textarea,select,[contenteditable="true"]';

const settingsShow = (): boolean => /\/~?settings(\/|$)/.test(location.pathname);

/** How much a press on `element` decides. */
export function weightOf(element: HTMLElement): Weight {
	if (element.matches("a[href]")) return "free";
	if (element.closest(REQUESTS) !== null) return "never";
	if (element.matches(SETS)) return "confirm";
	// On a Settings screen what is picked or typed is saved as it is, whatever it is called.
	if (settingsShow() && element.matches(FILLS)) return "confirm";
	const around = element.closest('[role="dialog"],[role="alertdialog"]');
	const title = around?.getAttribute("aria-label") ?? around?.querySelector("h1,h2,h3")?.textContent ?? "";
	return weighty(nameOf(element)) || weighty(title) ? "confirm" : "free";
}

export function press(element: HTMLElement): boolean {
	if (!element.isConnected || element.matches(":disabled,[aria-disabled=true]")) return false;
	element.scrollIntoView({ block: "nearest" });
	const { left, top, width, height } = element.getBoundingClientRect();
	const at = { bubbles: true, cancelable: true, button: 0, clientX: left + width / 2, clientY: top + height / 2 };
	element.dispatchEvent(new PointerEvent("pointerdown", { ...at, buttons: 1, isPrimary: true, pointerType: "mouse" }));
	element.dispatchEvent(new MouseEvent("mousedown", { ...at, buttons: 1, detail: 1 }));
	element.focus({ preventScroll: true });
	element.dispatchEvent(new PointerEvent("pointerup", { ...at, isPrimary: true, pointerType: "mouse" }));
	element.dispatchEvent(new MouseEvent("mouseup", { ...at, detail: 1 }));
	element.click();
	return true;
}

export function type(element: HTMLElement, text: string): boolean {
	if (!element.isConnected) return false;
	element.focus();
	if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
		if (element.type === "password") return false;
		// React keeps its own idea of the value; the element's own setter tells it.
		const own = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), "value");
		own?.set?.call(element, text);
		element.dispatchEvent(new Event("input", { bubbles: true }));
		return true;
	}
	if (!element.isContentEditable) return false;
	getSelection()?.selectAllChildren(element);
	return document.execCommand("insertText", false, text);
}

export function closeOver(): void {
	const target = document.activeElement ?? document.body;
	target.dispatchEvent(
		new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }),
	);
}
