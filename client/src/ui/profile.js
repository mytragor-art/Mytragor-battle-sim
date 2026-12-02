const DISPLAY_NAME_KEY = "mytragor.displayName";
const AVATAR_KEY = "mytragor.avatar";
export function getDisplayName() {
    try {
        return accountStore.initialized ? localStorage.getItem(scopedKey(DISPLAY_NAME_KEY)) || "" : "";
    }
    catch {
        return "";
    }
}
export function setDisplayName(name) {
    const value = String(name || "").trim();
    try {
        localStorage.setItem(scopedKey(DISPLAY_NAME_KEY), value);
    }
    catch {
        // no-op
    }
}
export function clearDisplayName() {
    try {
        localStorage.removeItem(scopedKey(DISPLAY_NAME_KEY));
    }
    catch {
        // no-op
    }
}
export function getAvatarId() {
    try {
        return accountStore.initialized ? localStorage.getItem(scopedKey(AVATAR_KEY)) || "" : "";
    }
    catch {
        return "";
    }
}
import { accountStore, scopedKey } from "../account/runtime";
