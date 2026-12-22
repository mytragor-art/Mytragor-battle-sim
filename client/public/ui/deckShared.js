(function (global) {
	"use strict";

	const CHOSEN_IMAGES = {
		katsu: "../chosens/layout-escolhido_katsuvingador.png",
		valbrak: "../chosens/layout-escolhido_valbrak.png",
		leafae: "../chosens/layout-escolhido_leafaefloresta.png",
		ademais: "../chosens/layout-escolhido_Ademais.png"
	};

	const CARD_BACK_IMAGE = "layout-background.ai.png";
	const DECK_EDIT_DRAFT_KEY = "mytragor_deck_edit_draft";
	const ASSET_CACHE_VERSION = "2026-12-22-frame-63x88";

	function accountReady() {
		if (global.MytragorAccount) return global.MytragorAccount.ready;
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => reject(new Error("A integracao de contas nao carregou. Atualize a pagina; os baralhos locais foram preservados.")), 15000);
			global.addEventListener("mytragor:account-ready", () => {
				clearTimeout(timer);
				global.MytragorAccount.ready.then(resolve, reject);
			}, { once: true });
		});
	}

	function storageKey(key) {
		return global.MytragorAccount.key(key);
	}

	function normalizeCardName(value) {
		return String(value || "")
			.toLowerCase()
			.normalize("NFD")
			.replace(/[\u0300-\u036f]/g, "")
			.trim();
	}

	function matchesCardName(card, value) {
		const expected = normalizeCardName(value);
		if (!expected || !card) return false;
		if (normalizeCardName(card.name) === expected) return true;
		return Array.isArray(card.aliases) && card.aliases.some((alias) => normalizeCardName(alias) === expected);
	}

	function normalizeDeck(raw, index) {
		const source = raw && typeof raw === "object" ? raw : {};
		const cards = Array.isArray(source.cards)
			? source.cards
				.map((card) => {
					if (typeof card === "string") return card;
					if (card && typeof card === "object" && typeof card.name === "string") return card.name;
					return String(card || "").trim();
				})
				.filter(Boolean)
			: [];
		const leaderDef = global.CARD_DEFS.find((card) => {
			if (!card || card.kind !== "leader") return false;
			if (source.leaderKey && String(card.key || "").toLowerCase() === String(source.leaderKey || "").toLowerCase()) return true;
			return matchesCardName(card, source.leader || source.leaderName || "");
		}) || null;
		const deckName = String(source.deckName || source.leader || source.leaderName || `Baralho ${index + 1}`);
		const leaderName = String((leaderDef && leaderDef.name) || source.leader || source.leaderName || "");
		const accessories = source.accessories && typeof source.accessories === "object"
			? {
				playmat: String(source.accessories.playmat || "").trim(),
				sleeve: String(source.accessories.sleeve || "").trim(),
			}
			: null;
		return {
			...source,
			deckName,
			leader: leaderName,
			leaderName,
			leaderKey: source.leaderKey ? String(source.leaderKey) : (leaderDef && leaderDef.key ? String(leaderDef.key) : ""),
			leaderImg: source.leaderImg ? String(source.leaderImg) : "",
			fragImg: source.fragImg ? String(source.fragImg) : "",
			tags: Array.isArray(source.tags) ? source.tags.map((tag) => String(tag)) : [],
			cards,
			accessories
		};
	}

	function getDeckName(deck) {
		return deck.deckName || deck.leader || deck.leaderName || "Baralho";
	}

	function getLeaderName(deck) {
		return deck.leader || deck.leaderName || "Desconhecido";
	}

	function getDeckKey(deck) {
		if (deck._id) return `remote:${deck._id}`;
		return [getDeckName(deck), getLeaderName(deck), deck.fragImg || "", (deck.cards || []).join("|")].join("::");
	}

	function validateDeck(deck) {
		const leader = global.CARD_DEFS.find(card => card.kind === "leader"
			&& (matchesCardName(card, deck.leaderName || deck.leader) || (deck.leaderKey && card.key === deck.leaderKey)));
		if (!leader || !Array.isArray(deck.cards) || deck.cards.length !== 40) return "Escolha um lider e complete 40 cartas antes de jogar.";
		const counts = new Map();
		for (const name of deck.cards) {
			const card = getCardDef(name);
			if (!card || !["ally", "spell", "equip", "env", "truque"].includes(card.kind)
				|| String(card.key || "").startsWith("token_") || String(card.img || "").includes("/tokens/")
				|| card.name === "Cidadãos Unidos") return `Carta nao jogavel no baralho: ${name}`;
			counts.set(card.name, (counts.get(card.name) || 0) + 1);
			if (counts.get(card.name) > 3) return `Maximo de 3 copias: ${card.name}`;
			const faction = normalizeCardName(card.filiacao || "");
			const leaderFaction = normalizeCardName(leader.filiacao || leader.filiation || "");
			if (leaderFaction && faction !== "neutra" && faction !== leaderFaction) return `Carta de outra filiacao: ${card.name}`;
		}
		return "";
	}

	function openDeckInEditor(deck) {
		try {
			global.localStorage.setItem(storageKey(DECK_EDIT_DRAFT_KEY), JSON.stringify({
				mode: "edit",
				deck: normalizeDeck(deck, 0)
			}));
		} catch (error) {
			console.warn("openDeckInEditor failed", error);
		}
		global.location.href = "deckbuilder.html?edit=1";
	}

	function normalizeLeaderKey(value) {
		return String(value || "")
			.toLowerCase()
			.normalize("NFD")
			.replace(/[\u0300-\u036f]/g, "")
			.replace(/[^a-z0-9]+/g, "");
	}

	function resolveLeaderImage(deck) {
		if (deck.leaderImg && !/(^|\/)layout-(valbrak|katsuvingador|leafaefloresta|ademais)\.ai\.png(?:[?#].*)?$/i.test(deck.leaderImg)) return deck.leaderImg;
		const leaderKey = normalizeLeaderKey(`${deck.leaderKey || deck.leader || deck.leaderName || ""} ${deck.leaderImg || ""}`);
		if (leaderKey.includes("ademais")) return CHOSEN_IMAGES.ademais;
		if (leaderKey.includes("katsu")) return CHOSEN_IMAGES.katsu;
		if (leaderKey.includes("valbrak")) return CHOSEN_IMAGES.valbrak;
		if (leaderKey.includes("leafae")) return CHOSEN_IMAGES.leafae;
		return CARD_BACK_IMAGE;
	}

	function updateDeckCount(count) {
		const element = global.document.getElementById("deckCount");
		if (element) element.textContent = `${count} baralho${count === 1 ? "" : "s"} salvo${count === 1 ? "" : "s"}`;
	}

	function withAssetVersion(url) {
		try {
			const resolved = new URL(url, global.location.href);
			if (!/^https?:$/i.test(resolved.protocol)) return resolved.href;
			if (resolved.origin !== global.location.origin) return resolved.href;
			resolved.searchParams.set("v", ASSET_CACHE_VERSION);
			return resolved.href;
		} catch {
			return url;
		}
	}

	function resolveImg(path) {
		if (!path) return CARD_BACK_IMAGE;
		try {
			if (/^(data:|file:|\/\/)/i.test(path)) return path;
			let normalized = String(path).replace(/\\/g, "/").replace(/[?#].*$/, "").replace(/^\.\//, "").replace(/^\.\.\//, "").replace(/^\/+/, "");
			const href = (global.location && global.location.href) || "";
			const pathname = (global.location && global.location.pathname) || "";
			const inLegacyAssetsUi = pathname.includes("/assets/ui/");
			const inUi = pathname.includes("/ui/");

			if (normalized.startsWith("assets/")) {
				if (inLegacyAssetsUi) {
					const marker = "/assets/ui/";
					const idx = href.indexOf(marker);
					if (idx >= 0) {
						const root = href.slice(0, idx + 1);
						return new URL(normalized, root).href;
					}
				}
				normalized = normalized.slice("assets/".length);
			}

			if (/^(?:allies|spell|equip|envs|chosens|fragments|trick|coleções)\/.+\.(?:png|jpe?g|webp|avif)$/i.test(normalized)) {
				normalized = `publicadas/${normalized.replace(/\.(?:png|jpe?g|webp|avif)$/i, ".png")}`;
			}
			const candidate = inLegacyAssetsUi || inUi ? `../${normalized}` : normalized;
			return withAssetVersion(new URL(candidate, href).href);
		} catch {
			return path;
		}
	}

	function resolveThumbImg(path) {
		if (!path) return resolveImg(CARD_BACK_IMAGE);
		try {
			let normalized = String(path).replace(/\\/g, "/").replace(/[?#].*$/, "").replace(/^\.\//, "").replace(/^\.\.\//, "").replace(/^\/+/, "");
			if (normalized.startsWith("assets/")) {
				normalized = normalized.slice("assets/".length);
			}
			const thumbPath = `publicadas/${normalized.replace(/\.(png|jpe?g|webp|avif)$/i, ".thumb.webp")}`;
			return resolveImg(thumbPath);
		} catch {
			return resolveImg(path);
		}
	}

	function attachGridThumb(imgEl, assetPath) {
		if (!imgEl) return;
		const fallbackSrc = resolveImg(assetPath || CARD_BACK_IMAGE);
		imgEl.loading = "lazy";
		imgEl.decoding = "async";
		imgEl.dataset.fallbackSrc = fallbackSrc;
		imgEl.src = resolveThumbImg(assetPath || CARD_BACK_IMAGE);
		imgEl.onerror = function () {
			if (this.dataset.fallbackSrc && this.src !== this.dataset.fallbackSrc) {
				this.src = this.dataset.fallbackSrc;
				return;
			}
			this.src = CARD_BACK_IMAGE;
		};
	}

	function getCardDef(cardName) {
		if (!global.CARD_DEFS) return null;
		return global.CARD_DEFS.find((card) => matchesCardName(card, cardName)) || null;
	}

	function getCardImg(cardName) {
		const def = getCardDef(cardName);
		return resolveImg(def && def.img ? def.img : CARD_BACK_IMAGE);
	}

	function getFragmentCurve(cardNames) {
		const counts = Array(8).fill(0);
		const unavailable = [];
		let total = 0;
		let totalCost = 0;
		for (const name of cardNames) {
			const card = getCardDef(name);
			if (card && ["leader", "chosen", "fragment"].includes(card.kind)) continue;
			const cost = card && card.cost;
			if (typeof cost !== "number" || !Number.isInteger(cost) || cost < 0) {
				unavailable.push(name);
				continue;
			}
			counts[Math.min(cost, 7)] += 1;
			totalCost += cost;
			total += 1;
		}
		return { counts, total, average: total ? totalCost / total : null, unavailable };
	}

	function getDeckPower(cardNames) {
		let attack = 0;
		let resistance = 0;
		let total = 0;
		const unavailable = [];
		for (const name of cardNames) {
			const card = getCardDef(name);
			if (card && card.kind !== "ally") continue;
			const atk = card && (card.damage ?? card.atkBonus);
			const res = card && card.ac;
			if (typeof atk !== "number" || !Number.isFinite(atk) || atk < 0
				|| typeof res !== "number" || !Number.isFinite(res) || res < 0) {
				unavailable.push(name);
				continue;
			}
			attack += atk;
			resistance += res;
			total += 1;
		}
		return { attack, resistance, total, unavailable };
	}

	function getGridCardImg(cardName) {
		const def = getCardDef(cardName);
		return resolveThumbImg(def && def.img ? def.img : CARD_BACK_IMAGE);
	}

	function encodeDeck(deck) {
		return global.MytragorDeckCode.encodeDeck(deck);
	}

	function decodeDeck(code) {
		return global.MytragorDeckCode.decodeDeck(code);
	}

	function getDeckShareUrl(deck) {
		const url = new URL("deckbuilder.html", global.location.href);
		url.searchParams.set("lista", encodeDeck(deck));
		return url.href;
	}

	async function getSavedDecks() {
		try {
			await accountReady();
			return (await global.MytragorAccount.list()).map(normalizeDeck);
		} catch (error) {
			console.error("Falha ao carregar baralhos", error);
			if (global.MytragorAccount) global.MytragorAccount.report(error);
			else global.alert(error.message);
			throw error;
		}
	}

	global.MytragorDeckShared = {
		ASSET_CACHE_VERSION,
		CARD_BACK_IMAGE,
		CHOSEN_IMAGES,
		DECK_EDIT_DRAFT_KEY,
		attachGridThumb,
		accountReady,
		storageKey,
		validateDeck,
		decodeDeck,
		encodeDeck,
		getCardDef,
		getDeckShareUrl,
		getFragmentCurve,
		getDeckPower,
		getCardImg,
		getDeckKey,
		getDeckName,
		getGridCardImg,
		getLeaderName,
		getSavedDecks,
		matchesCardName,
		normalizeCardName,
		normalizeDeck,
		normalizeLeaderKey,
		openDeckInEditor,
		resolveImg,
		resolveLeaderImage,
		resolveThumbImg,
		updateDeckCount,
		withAssetVersion
	};
})(window);