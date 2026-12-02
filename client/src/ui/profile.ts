const DISPLAY_NAME_KEY = "mytragor.displayName";
const AVATAR_KEY = "mytragor.avatar";

export function getDisplayName(): string {
	try {
		return accountStore.initialized ? localStorage.getItem(scopedKey(DISPLAY_NAME_KEY)) || "" : "";
	} catch {
		return "";
	}
}

export function setDisplayName(name: string): void {
	const value = String(name || "").trim();
	try {
		localStorage.setItem(scopedKey(DISPLAY_NAME_KEY), value);
	} catch {
		// no-op
	}
}

export function clearDisplayName(): void {
	try {
		localStorage.removeItem(scopedKey(DISPLAY_NAME_KEY));
	} catch {
		// no-op
	}
}

export function getAvatarId(): string {
	try {
		return accountStore.initialized ? localStorage.getItem(scopedKey(AVATAR_KEY)) || "" : "";
	} catch {
		return "";
	}
}
import { accountStore, scopedKey } from "../account/runtime";
