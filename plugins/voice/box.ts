// The message boxes on the page, and what voice does in one: write, take back, send, stop the agent.
type Box = { readonly insert: (text: string) => void; readonly element: () => Element | null };

const boxes = new Set<Box>();
let written: { readonly box: Element; readonly text: string } | undefined;

export function addBox(box: Box): () => void {
	boxes.add(box);
	return () => boxes.delete(box);
}

const FIELD = '[contenteditable="true"],textarea';

/** The box with the focus, else the last one drawn that shows. */
function boxNow(): { readonly box: Box; readonly around: Element } | undefined {
	const shown = [...boxes].flatMap((box) => {
		const around = box.element()?.closest("[data-composer-field]");
		return around?.checkVisibility() ? [{ box, around }] : [];
	});
	return shown.find(({ around }) => around.contains(document.activeElement)) ?? shown.at(-1);
}

export function write(text: string): boolean {
	const now = boxNow();
	if (now === undefined) return false;
	now.box.insert(text);
	written = { box: now.around, text };
	return true;
}

/** Takes the words written last out again, where they still stand before the caret. */
export function scratch(): boolean {
	const last = written;
	const field = last?.box.querySelector<HTMLElement>(FIELD);
	if (last === undefined || !field?.isConnected) return false;
	field.focus();
	const selection = getSelection();
	if (selection === null) return false;
	// Where the caret is, else at the end: a box that had no focus while voice wrote has its caret at the start.
	for (const from of ["caret", "end"]) {
		if (from === "end") {
			selection.selectAllChildren(field);
			selection.collapseToEnd();
		}
		for (let at = 0; at < last.text.length; at++) selection.modify("extend", "backward", "character");
		if (plain(selection.toString()) === plain(last.text)) {
			written = undefined;
			return document.execCommand("delete");
		}
		selection.collapseToEnd();
	}
	return false;
}

const plain = (text: string) => text.replace(/\s+/g, " ").trim();

/** Presses Send, once it can be pressed: a box just written in takes a moment. */
export async function send(): Promise<boolean> {
	for (let tries = 0; tries < 20; tries++) {
		const button = boxNow()?.around.querySelector<HTMLButtonElement>("button[data-composer-send]");
		if (button && !button.disabled && button.ariaDisabled !== "true") {
			button.click();
			written = undefined;
			return true;
		}
		await new Promise((done) => setTimeout(done, 50));
	}
	return false;
}

export function stopAgent(): boolean {
	const button = boxNow()?.around.querySelector<HTMLButtonElement>("button[data-composer-stop]");
	button?.click();
	return button !== null && button !== undefined;
}
