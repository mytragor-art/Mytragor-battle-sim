/* Responsibility: read deck data from localStorage for lobby UI. */
import { accountReady, accountStore, reportAccountError } from "../account/runtime";

export type SavedDeck = {
	id: string;
	deckName: string;
	leaderName: string;
	leaderKey?: string;
	leaderImg?: string;
	fragImg?: string;
	tags?: string[];
	remoteId?: string;
	_owner?: string;
	_version?: number;
	_localSnapshot?: string;
	accessories?: {
		playmat?: string;
		sleeve?: string;
	};
	cards: string[];
};

const PLAY_DECK_KEY = "mytragor_play_deck";
declare global {
	interface Window {
		MytragorDeckShared: { validateDeck: (deck: SavedDeck) => string };
	}
}

const LEADER_ART_BY_KEY: Record<string, string> = {
	valbrak: "/chosens/layout-escolhido_valbrak.png",
	katsu: "/chosens/layout-escolhido_katsuvingador.png",
	leafae: "/chosens/layout-escolhido_leafaefloresta.png",
	ademais: "/chosens/layout-escolhido_Ademais.png"
};

export function resolveDeckAssetPath(path: string | undefined, fallback = "/publicadas/ui/layout-background.ai.thumb.webp"): string {
	const assetPath = String(path || "").trim();
	if (!assetPath) return fallback;
	if (/^(?:https?:|data:|file:|\/\/)/i.test(assetPath)) return assetPath;
	const normalized = `/${assetPath.replace(/^(?:\.\.\/|\.\/)+/, "").replace(/^\/+/, "")}`;
	if (/^\/(?:allies|spell|equip|envs|chosens|fragments|trick|coleções)\/.+\.(?:png|jpe?g|webp|avif)(?:[?#].*)?$/i.test(normalized)) {
		const [base, hash] = normalized.replace(/\.(?:png|jpe?g|webp|avif)(?=[?#]|$)/i, ".png").split("#", 2);
		return `/publicadas${base}${base.includes("?") ? "&" : "?"}v=2026-12-22-frame-63x88${hash === undefined ? "" : `#${hash}`}`;
	}
	return normalized;
}

export function resolveLeaderArtwork(deck: Pick<SavedDeck, "leaderImg" | "leaderKey" | "leaderName">): string {
	if (deck.leaderImg && !/(^|\/)layout-(valbrak|katsuvingador|leafaefloresta|ademais)\.ai\.png(?:[?#].*)?$/i.test(deck.leaderImg)) return resolveDeckAssetPath(deck.leaderImg);
	const leaderKey = `${deck.leaderKey || ""} ${deck.leaderName || ""} ${deck.leaderImg || ""}`.toLowerCase();
	const artwork = Object.entries(LEADER_ART_BY_KEY).find(([key]) => leaderKey.includes(key))?.[1];
	return resolveDeckAssetPath(artwork);
}

function normalizeCards(cards: unknown): string[] {
	if (!Array.isArray(cards)) return [];
	return cards
		.map((card) => {
			if (typeof card === "string") return card;
			if (card && typeof card === "object") {
				const record = card as Record<string, unknown>;
				return String(record.name || record.id || record.cardId || "").trim();
			}
			return String(card || "").trim();
		})
		.filter(Boolean);
}

function normalizeSavedDeck(input: unknown, index: number): SavedDeck {
	const deck = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
	const remoteId = String(deck._id || "").trim();
	const id = String(deck.deckId || deck.id || remoteId || `local_${index}`);
	const leaderName = String(deck.leaderName || deck.leader || deck.leaderId || "").trim();
	const deckName = String(deck.deckName || leaderName || `Baralho ${index + 1}`).trim();
	const cards = normalizeCards(deck.cards);
	return {
		id,
		deckName,
		leaderName,
		leaderKey: String(deck.leaderKey || "").trim(),
		leaderImg: String(deck.leaderImg || "").trim(),
		fragImg: String(deck.fragImg || "").trim(),
		tags: Array.isArray(deck.tags) ? deck.tags.map((tag) => String(tag)) : [],
		remoteId: remoteId || undefined,
		_owner: typeof deck._owner === "string" ? deck._owner : undefined,
		_version: typeof deck._version === "number" ? deck._version : undefined,
		_localSnapshot: typeof deck._localSnapshot === "string" ? deck._localSnapshot : undefined,
		accessories: deck.accessories && typeof deck.accessories === "object" ? {
			playmat: String((deck.accessories as Record<string, unknown>).playmat || "").trim() || undefined,
			sleeve: String((deck.accessories as Record<string, unknown>).sleeve || "").trim() || undefined
		} : undefined,
		cards
	};
}

function isPlayableDeck(deck: SavedDeck): boolean {
	return !window.MytragorDeckShared.validateDeck(deck);
}

function normalizeDeckList(input: unknown): SavedDeck[] {
	if (!Array.isArray(input)) return [];
	return input.map((deck, index) => normalizeSavedDeck(deck, index)).filter(isPlayableDeck);
}

export function readSavedDecks(): SavedDeck[] {
	try {
		const decks = normalizeDeckList(accountStore.readDecks());
		if (!accountStore.initialized) return [];
		const play = localStorage.getItem(accountStore.key(PLAY_DECK_KEY));
		if (!play) return decks;
		const selected = normalizeDeckList([JSON.parse(play)]);
		return [...decks, ...selected.filter(deck => !deck.remoteId && !decks.some(item => item.id === deck.id))];
	} catch (error) {
		reportAccountError(error);
		return [];
	}
}

export async function hydrateSavedDecks(): Promise<SavedDeck[]> {
	try {
		await accountReady;
		await accountStore.list();
	} catch (error) {
		reportAccountError(error);
	}
	return readSavedDecks();
}
