import type { SupabaseClient } from "@supabase/supabase-js";

export type DeckDocument = Record<string, unknown> & {
	cards: unknown[];
	_id?: string;
	_owner?: string;
	_version?: number;
	_localSnapshot?: string;
};
export type DeckRow = {
	id: string; user_id: string; payload: DeckDocument; version: number; import_key: string | null;
};
export type Profile = { user_id: string; nickname: string; avatar: string; version: number };
export type InventoryItem = { item_id: string; category: string; free_for_all: boolean };
export const MAX_CLOUD_DECKS = 15;

export function checkedNickname(value: string): string {
	const nickname = value.trim().replace(/\s+/g, " ");
	if (!nickname.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim() || nickname.length > 18) {
		throw new Error("Informe um apelido de 1 a 18 caracteres.");
	}
	return nickname;
}

export const FREE_COSMETICS: readonly InventoryItem[] = [
	...["chosen:valbrak", "chosen:katsu", "chosen:leafae", "chosen:ademais", "filiacao:arcana", "filiacao:marcial", "filiacao:religioso", "filiacao:sombras"]
		.map(item_id => ({ item_id, category: "icon", free_for_all: true })),
	...["no-playmat", "mytragor-classic", "playmat-executor", "playmat-leao-rei-sagrado", "playmat-livro-arcano", "playmat-sede-de-vinganca"]
		.map(item_id => ({ item_id, category: "playmat", free_for_all: true })),
	...["no-sleeve", "sleeve-arcano", "sleeve-marcial", "sleeve-religioso", "sleeve-sombras"]
		.map(item_id => ({ item_id, category: "sleeve", free_for_all: true }))
];

export function assertCosmetic(items: readonly InventoryItem[], category: string, value: unknown): void {
	if (value === undefined || value === null || value === "") return;
	if (typeof value !== "string" || !items.some(item => item.category === category && item.item_id === value)) {
		throw new Error(`Cosmetico indisponivel para esta conta: ${String(value)}`);
	}
}

export function assertDeckCosmetics(items: readonly InventoryItem[], deck: DeckDocument): void {
	const accessories = deck.accessories;
	if (accessories !== undefined && accessories !== null && (typeof accessories !== "object" || Array.isArray(accessories))) {
		throw new Error("Acessorios invalidos.");
	}
	for (const category of ["playmat", "sleeve"]) {
		assertCosmetic(items, category, accessories && category in accessories ? Reflect.get(accessories, category) : undefined);
		assertCosmetic(items, category, deck[`${category}Id`]);
	}
}

export function parseDecks(raw: string | null): DeckDocument[] {
	if (!raw) return [];
	const data: unknown = JSON.parse(raw);
	if (!Array.isArray(data) || data.some(deck => !deck || typeof deck !== "object" || !Array.isArray(deck.cards))) {
		throw new Error("Os baralhos locais estao invalidos. Preserve o armazenamento e recupere uma copia.");
	}
	return data;
}

function documentFromRow(row: DeckRow): DeckDocument {
	return { ...row.payload, deckId: row.id, _id: row.id, _owner: row.user_id, _version: row.version };
}

export class AccountStore {
	userId: string | null = null;
	initialized = false;
	profile: Profile | null = null;
	constructor(
		readonly client: SupabaseClient | null,
		readonly storage: Storage,
		readonly notify: () => void,
		readonly report: (error: unknown) => void,
		readonly inventoryEnabled = false,
		readonly requireAccounts: () => Promise<void> = async () => {}
	) {}

	async loadInventory(): Promise<readonly InventoryItem[]> {
		const owner = this.userId;
		if (!this.inventoryEnabled) return FREE_COSMETICS.map(item => ({ ...item }));
		if (!this.client) throw new Error("Configure o Supabase para carregar o inventario.");
		const items: InventoryItem[] = [];
		for (let offset = 0; ; offset += 200) {
			const { data, error } = await this.client.rpc("mytragor_inventory").range(offset, offset + 199);
			if (error) throw error;
			if (this.userId !== owner) throw new Error("A conta mudou. Reabra o inventario na conta correta.");
			if (!Array.isArray(data)) throw new Error("Resposta de inventario invalida.");
			for (const row of data) {
				if (!row || typeof row !== "object" || typeof row.item_id !== "string"
					|| typeof row.category !== "string" || typeof row.free_for_all !== "boolean") {
					throw new Error("Item de inventario invalido.");
				}

				items.push({ item_id: row.item_id, category: row.category, free_for_all: row.free_for_all });
			}
			if (data.length < 200) return items;
		}
	}

	async validateDeckCosmetics(deck: DeckDocument, owner: string | null): Promise<void> {
		if (this.userId !== owner) throw new Error("A conta mudou. Reabra o baralho na conta correta.");
		if (owner) await this.authorize(owner);
		const items = await this.loadInventory();
		if (this.userId !== owner) throw new Error("A conta mudou. Nenhum baralho foi enviado.");
		assertDeckCosmetics(items, deck);
	}

	key(key: string): string {
		return this.userId ? `mytragor.account.${this.userId}.${key}` : key;
	}

	assertUser(owner: string): void {
		if (!owner || this.userId !== owner) throw new Error("A conta mudou. Reabra o baralho na conta correta; suas alteracoes nao foram enviadas.");
	}

	private async authorize(owner: string): Promise<void> {
		await this.requireAccounts();
		this.assertUser(owner);
	}

	setUser(id: string | null): void {
		const changed = !this.initialized || this.userId !== id;
		this.userId = id;
		this.initialized = true;
		if (changed) {
			this.profile = null;
			this.notify();
		}
	}

	readDecks(): DeckDocument[] {
		if (!this.initialized) return [];
		const decks = parseDecks(this.storage.getItem(this.key("mytragor_decks")));
		if (this.userId) return decks.filter(deck => deck._owner === this.userId);
		return decks.map(deck => ({ ...deck, _localSnapshot: JSON.stringify(deck) }));
	}

	cache(owner: string, decks: DeckDocument[]): void {
		this.assertUser(owner);
		try {
			this.storage.setItem(this.key("mytragor_decks"), JSON.stringify(decks));
		} catch (error) {
			this.report(new Error(`Gravacao remota confirmada, mas o cache local falhou: ${String(error)}`));
		}
	}

	async list(): Promise<DeckDocument[]> {
		const owner = this.userId;
		if (!owner || !this.client) return this.readDecks();
		await this.authorize(owner);
		const decks: DeckDocument[] = [];
		for (let offset = 0; ; offset += 200) {
			const { data, error } = await this.client.from("mytragor_decks").select("*")
				.eq("user_id", owner).order("created_at").order("id").range(offset, offset + 199);
			if (error) throw error;
			this.assertUser(owner);
			decks.push(...(data as DeckRow[]).map(documentFromRow));
			if (data.length < 200) break;
		}
		await this.authorize(owner);
		this.cache(owner, decks);
		return decks;
	}

	async save(deck: DeckDocument, expectedOwner: string | null): Promise<DeckDocument> {
		if (this.userId !== expectedOwner) throw new Error("A conta mudou. Nenhum baralho foi enviado.");
		if (!Array.isArray(deck.cards)) throw new Error("Lista de cartas invalida.");
		await this.validateDeckCosmetics(deck, expectedOwner);
		if (!expectedOwner) {
			const decks = parseDecks(this.storage.getItem("mytragor_decks"));
			const id = String(deck.deckId || deck.id || crypto.randomUUID());
			const saved = { ...deck, deckId: id };
			delete saved._id; delete saved._owner; delete saved._version;
			delete saved._localSnapshot;
			const index = decks.findIndex(item => (item.deckId || item.id) === id
				|| (typeof deck._localSnapshot === "string" && JSON.stringify(item) === deck._localSnapshot));
			if (deck._localSnapshot && (index < 0 || JSON.stringify(decks[index]) !== deck._localSnapshot)) {
				throw new Error("Conflito local: o baralho mudou ou foi excluido em outra aba. Salve como novo ou reabra o original.");
			}
			if (index < 0) decks.push(saved); else decks[index] = saved;
			this.storage.setItem("mytragor_decks", JSON.stringify(decks));
			this.notify();
			return { ...saved, _localSnapshot: JSON.stringify(saved) };
		}
		if (!this.client) throw new Error("Supabase nao configurado.");
		const { _id, _owner, _version, _localSnapshot, ...payload } = deck;
		let result;
		if (_id) {
			if (_owner !== expectedOwner || !Number.isInteger(_version)) throw new Error("Reabra o baralho antes de editar.");
			result = await this.client.from("mytragor_decks").update({ payload })
				.eq("id", _id).eq("user_id", expectedOwner).eq("version", _version).select("*").maybeSingle();
		} else {
			result = await this.client.from("mytragor_decks").insert({ user_id: expectedOwner, payload }).select("*").single();
		}
		if (result.error) throw result.error;
		this.assertUser(expectedOwner);
		if (!result.data) throw new Error("Conflito: o baralho mudou ou foi excluido em outro dispositivo. Suas alteracoes continuam no editor. Salve como novo ou reabra o original.");
		const saved = documentFromRow(result.data as DeckRow);
		const decks = this.readDecks().filter(item => item._id !== saved._id);
		decks.push(saved);
		this.cache(expectedOwner, decks);
		this.notify();
		return saved;
	}

	async remove(deck: DeckDocument): Promise<void> {
		const owner = this.userId;
		if (deck._owner && deck._owner !== owner) throw new Error("Reabra o baralho na conta correta.");
		if (owner) await this.authorize(owner);
		if (!owner) {
			const id = deck.deckId || deck.id;
			const decks = parseDecks(this.storage.getItem("mytragor_decks"));
			const index = decks.findIndex(item => (typeof deck._localSnapshot === "string" && JSON.stringify(item) === deck._localSnapshot)
				|| (id ? (item.deckId || item.id) === id
					: item.deckName === deck.deckName && String(item.leaderName || item.leader || "") === String(deck.leaderName || deck.leader || "")
						&& JSON.stringify(item.cards) === JSON.stringify(deck.cards)));
			if (index < 0) throw new Error("Baralho local nao encontrado. Atualize a lista.");
			if (deck._localSnapshot && JSON.stringify(decks[index]) !== deck._localSnapshot) {
				throw new Error("Conflito local ao excluir. Atualize a lista.");
			}
			decks.splice(index, 1);
			this.storage.setItem("mytragor_decks", JSON.stringify(decks));
		} else {
			if (!this.client || deck._owner !== owner || !deck._id || !deck._version) throw new Error("Reabra o baralho na conta correta.");
			const { data, error } = await this.client.from("mytragor_decks").delete()
				.eq("user_id", owner).eq("id", deck._id).eq("version", deck._version).select("id");
			if (error) throw error;
			this.assertUser(owner);
			if (!data?.length) throw new Error("Conflito ao excluir: o baralho mudou. Atualize a lista.");
			this.cache(owner, this.readDecks().filter(item => item._id !== deck._id));
		}
		this.notify();
	}

	async loadProfile(): Promise<Profile | null> {
		const owner = this.userId;
		if (!owner || !this.client) return null;
		await this.authorize(owner);
		const { data, error } = await this.client.from("mytragor_profiles").select("*").eq("user_id", owner).maybeSingle();
		if (error) throw error;
		if (this.userId !== owner) {
			console.debug("Mytragor conta: leitura de perfil cancelada porque a conta mudou.");
			return null;
		}
		await this.authorize(owner);
		this.profile = data as Profile | null;
		if (this.profile) {
			this.storage.setItem(this.key("mytragor.displayName"), this.profile.nickname);
			this.storage.setItem(this.key("mytragor.avatar"), this.profile.avatar);
		}
		return this.profile;
	}

	async saveProfile(nickname: string, avatar: string): Promise<void> {
		const owner = this.userId;
		if (!owner || !this.client) throw new Error("Entre na sua conta.");
		await this.authorize(owner);
		const cleanNickname = checkedNickname(nickname);
		if (avatar !== this.profile?.avatar) assertCosmetic(await this.loadInventory(), "icon", avatar);
		this.assertUser(owner);
		const values = { nickname: cleanNickname, avatar };
		const query = this.profile
			? this.client.from("mytragor_profiles").update(values).eq("user_id", owner).eq("version", this.profile.version)
			: this.client.from("mytragor_profiles").insert({ user_id: owner, ...values });
		const { data, error } = await query.select("*").maybeSingle();
		if (error) {
			if (error.code === "23505" && error.message.includes("mytragor_profiles_nickname_unique")) {
				throw new Error("Este apelido ja esta em uso. Escolha outro.");
			}
			throw error;
		}
		this.assertUser(owner);
		if (!data) throw new Error("O perfil mudou em outro dispositivo. Recarregue antes de salvar.");
		this.profile = data as Profile;
		this.storage.setItem(this.key("mytragor.displayName"), values.nickname);
		this.storage.setItem(this.key("mytragor.avatar"), avatar);
		this.notify();
	}

	localImportCandidates(): DeckDocument[] {
		const decks = parseDecks(this.storage.getItem("mytragor_decks"));
		const play = this.storage.getItem("mytragor_play_deck");
		if (play) {
			const [candidate] = parseDecks(`[${play}]`);
			const id = candidate.deckId || candidate.id;
			if (!decks.some(deck => (id && (deck.deckId || deck.id) === id)
				|| JSON.stringify([deck.deckName, deck.leaderName || deck.leader, deck.cards])
					=== JSON.stringify([candidate.deckName, candidate.leaderName || candidate.leader, candidate.cards]))) decks.push(candidate);
		}
		const preferences: unknown = JSON.parse(this.storage.getItem("mytragor_accessory_prefs") || "null");
		return decks.map(deck => deck.accessories || !preferences ? deck : { ...deck, accessories: preferences });
	}

	async importLocal(): Promise<number> {
		const owner = this.userId;
		if (!owner || !this.client) throw new Error("Entre antes de importar.");
		await this.authorize(owner);
		const items = await this.loadInventory();
		this.assertUser(owner);
		const unique = new Map<string, { user_id: string; import_key: string; payload: DeckDocument }>();
		for (const source of this.localImportCandidates()) {
			assertDeckCosmetics(items, source);
			const { _id, _owner, _version, _localSnapshot, ...payload } = source;
			const identity = String(source.deckId || source.id || _id || JSON.stringify(payload));
			const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(identity));
			const key = `local-v1:${Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("")}`;
			unique.set(key, { user_id: owner, import_key: key, payload });
		}
		this.assertUser(owner);
		const rows = [...unique.values()];
		if (!rows.length) return 0;
		let total = 0;
		const existing = new Set<string>();
		for (let offset = 0; ; offset += 200) {
			const { data, error } = await this.client.from("mytragor_decks").select("import_key")
				.eq("user_id", owner).order("id").range(offset, offset + 199);
			if (error) throw error;
			this.assertUser(owner);
			total += data.length;
			for (const row of data) if (typeof row.import_key === "string") existing.add(row.import_key);
			if (data.length < 200) break;
		}
		const pending = rows.filter(row => !existing.has(row.import_key));
		if (pending.length && total + pending.length > MAX_CLOUD_DECKS) {
			throw new Error(`A importacao excederia o limite de ${MAX_CLOUD_DECKS} baralhos na nuvem. Restam ${Math.max(0, MAX_CLOUD_DECKS - total)} vagas. Nenhum novo baralho foi importado; os originais locais foram preservados.`);
		}
		this.assertUser(owner);
		if (pending.length) {
			const { error } = await this.client.from("mytragor_decks")
				.upsert(pending, { onConflict: "user_id,import_key", ignoreDuplicates: true });
			if (error) throw error;
			const { data, error: verificationError } = await this.client.from("mytragor_decks").select("import_key")
				.eq("user_id", owner).in("import_key", pending.map(row => row.import_key));
			if (verificationError) throw verificationError;
			this.assertUser(owner);
			if (data?.length !== pending.length) throw new Error("Importacao ainda nao confirmada. Tente novamente; os originais locais foram preservados.");
		}
		await this.list();
		this.notify();
		return rows.length;
	}
}
