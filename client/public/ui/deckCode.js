(function (global) {
	"use strict";

	// Permanent MTG2 IDs: only append entries; never reorder, remove or reuse an ID.
	const CARD_NAMES = Object.freeze([
		"Valbrak, O Mago Popular", "Katsu, o Vingador", "Leafae, Guardião da Floresta",
		"Ademais, Aranhas Negras", "Ranza, o Arqueiro das Trevas", "Cervo de Galhos Brancos",
		"Cão de Caça Feroz", "Jabuti Barreira", "Aranhas Negras, Agiota", "Aranhas Negras, Novato",
		"Cidadãos Unidos", "Aranhas Negras, Mascote", "Gladiador Aposentado", "Aranhas Negras, Executor",
		"Goblin Sabotador", "Thorn, o Martelo da Montanha", "Urso Negro", "Bartolomeu, o Inspirador",
		"Batedor Kobold", "Aprendiz de Magia", "Gladiador Impenetrável", "Gladiador Ousado",
		"Tamanduá Guardião", "Leão Rei Sagrado", "Aerin Nieloy", "Informante do Beco",
		"Gamboa, a Caçadora", "Miliciano da Vila", "Charlatão da Vila", "Estudante Arcano",
		"Xamã Kobold", "Toupeira Escavadora", "Porco-espinho Furioso", "Hiena Carniceira",
		"Arnold, o Escudeiro", "O Protetor", "Gladiador Veloz", "Mãos Flamejantes",
		"Espionagem Sorrateira", "Profanação de Terreno", "Controle de Correntezas", "Ajuda do Povo",
		"Contrição", "Aranhas Negras, Emboscada", "Interrupção Perfeita", "Alerta de Fuga",
		"Tempestade Arcana", "Caminhos Perigosos", "Campos Ensanguentados", "Catedral Ensolarada",
		"Lâmina Serralhada", "Manto de Couro", "Orbe de Absorção", "Redoma Santa",
		"Aranhas Negras, Quelíceras", "Tônico Revigorante", "Bem Treinado", "Fruto Abençoado",
		"Invasão de Cativeiro", "Quebra-Aço", "Sede de Vingança", "Gladiador Implacável",
		"Yohan, Ronin Vigilante", "Livro Arcano Instável", "Aranhas Negras, Milícia",
		"Pica-pau Agulheiro", "Bom Fruto", "Aranhas Negras, Observadora", "Troca de Energia",
		"Aranhas Negras, Informante"
	]);
	const FRAGMENT_IMAGES = Object.freeze([
		"../fragments/layout-fragmento_arcano.png",
		"../fragments/layout-fragmento_marcial.png",
		"../fragments/layout-fragmento_religioso.png",
		"../fragments/layout-fragmento_sombras.png"
	]);
	const { getCardDef, matchesCardName } = global.MytragorDeckShared;
	const textEncoder = new TextEncoder();
	const textDecoder = new TextDecoder("utf-8", { fatal: true });

	function checksum(bytes) {
		let hash = 0x811c9dc5;
		for (const byte of bytes) hash = Math.imul(hash ^ byte, 0x01000193) >>> 0;
		return hash.toString(16).padStart(8, "0");
	}

	function toBase64(bytes) {
		return btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(""))
			.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
	}

	function resolveCard(reference) {
		let name;
		if (typeof reference === "number") {
			if (!Number.isInteger(reference) || reference < 0 || reference >= CARD_NAMES.length) {
				throw new Error("Este código usa uma carta não disponível. Atualize o simulador.");
			}
			name = CARD_NAMES[reference];
		} else if (typeof reference === "string" && reference) {
			name = reference;
		} else {
			throw new Error("Código com identificação de carta inválida.");
		}
		const card = getCardDef(name);
		if (!card) throw new Error(`Carta não reconhecida no código: ${name}.`);
		return card;
	}

	function cardReference(name) {
		const card = resolveCard(name);
		const index = CARD_NAMES.findIndex(entry => matchesCardName(card, entry));
		return index >= 0 ? index : card.name;
	}

	function normalizeData(raw) {
		if (!raw || typeof raw !== "object" || Array.isArray(raw)
			|| !Array.isArray(raw.cards) || raw.cards.length > 40
			|| raw.cards.some(name => typeof name !== "string" || !name)
			|| (raw.deckName != null && typeof raw.deckName !== "string")
			|| (raw.fragImg != null && typeof raw.fragImg !== "string")
			|| (raw.leader != null && typeof raw.leader !== "string")
			|| (raw.leaderName != null && typeof raw.leaderName !== "string")
			|| (raw.leaderKey != null && typeof raw.leaderKey !== "string")) {
			throw new Error("Código de baralho inválido: confira os dados e o limite de 40 cartas.");
		}
		let leader = null;
		if (raw.leaderKey) {
			leader = global.CARD_DEFS.find(card => card.kind === "leader"
				&& String(card.key || "").toLowerCase() === raw.leaderKey.toLowerCase()) || null;
			if (!leader) throw new Error("Escolhido não reconhecido no código.");
		} else if (raw.leaderName || raw.leader) {
			leader = resolveCard(raw.leaderName || raw.leader);
			if (leader.kind !== "leader") throw new Error("O Escolhido do código não é um líder.");
		}
		return {
			leaderName: leader ? leader.name : "",
			leaderKey: leader ? leader.key || "" : "",
			cards: raw.cards.map(name => resolveCard(name).name),
			fragImg: raw.fragImg || null,
			deckName: raw.deckName || ""
		};
	}

	function encodeDeck(raw) {
		const deck = normalizeData(raw);
		const fragmentIndex = FRAGMENT_IMAGES.indexOf(deck.fragImg);
		const payload = [
			deck.leaderName ? cardReference(deck.leaderName) : null,
			deck.cards.map(cardReference),
			fragmentIndex >= 0 ? fragmentIndex : deck.fragImg,
			deck.deckName
		];
		const bytes = textEncoder.encode(JSON.stringify(payload));
		if (bytes.length > 12000) throw new Error("Nome ou fragmento visual grande demais para compartilhar.");
		return `MTG2:${toBase64(bytes)}.${checksum(bytes)}`;
	}

	function decodeDeck(input) {
		if (typeof input !== "string") throw new Error("Cole um código de baralho válido.");
		let value = input.trim();
		if (/^https?:\/\//i.test(value)) {
			value = new URL(value).searchParams.get("lista");
			if (value == null) throw new Error("Este link não contém o parâmetro lista.");
		}
		const code = value.replace(/\s+/g, "");
		if (code.length > 17000) throw new Error("Código de baralho grande demais.");
		if (code.startsWith("MTG:")) {
			return normalizeData(JSON.parse(atob(code.slice(4))));
		}
		const match = code.match(/^MTG2:([A-Za-z0-9_-]+)\.([0-9a-f]{8})$/i);
		if (!match) throw new Error("Formato de código inválido. Use MTG: ou MTG2:.");
		const binary = atob(match[1].replace(/-/g, "+").replace(/_/g, "/"));
		const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
		if (checksum(bytes) !== match[2].toLowerCase()) {
			throw new Error("O código está incompleto ou foi alterado. Copie novamente.");
		}
		const payload = JSON.parse(textDecoder.decode(bytes));
		if (!Array.isArray(payload) || payload.length !== 4 || !Array.isArray(payload[1])) {
			throw new Error("Conteúdo do código de baralho inválido.");
		}
		let fragment = payload[2];
		if (typeof fragment === "number") {
			if (!Number.isInteger(fragment) || fragment < 0 || fragment >= FRAGMENT_IMAGES.length) {
				throw new Error("Fragmento visual inválido no código.");
			}
			fragment = FRAGMENT_IMAGES[fragment];
		}
		return normalizeData({
			leaderName: payload[0] == null ? "" : resolveCard(payload[0]).name,
			cards: payload[1].map(reference => resolveCard(reference).name),
			fragImg: fragment,
			deckName: payload[3]
		});
	}

	global.MytragorDeckCode = { encodeDeck, decodeDeck };
})(window);
