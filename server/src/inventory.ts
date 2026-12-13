import { requireAccountsRelease, supabaseConfig } from "./features";

export type CosmeticItem = { item_id: string; category: string; free_for_all: boolean };
export type InventoryContext = { accessToken: string | null; items: readonly CosmeticItem[] };

const originalFreeItems: Record<string, readonly string[]> = {
	icon: ["chosen:valbrak", "chosen:katsu", "chosen:leafae", "chosen:ademais", "filiacao:arcana", "filiacao:marcial", "filiacao:religioso", "filiacao:sombras"],
	playmat: ["no-playmat", "mytragor-classic", "playmat-executor", "playmat-leao-rei-sagrado", "playmat-livro-arcano", "playmat-sede-de-vinganca"],
	sleeve: ["no-sleeve", "sleeve-arcano", "sleeve-marcial", "sleeve-religioso", "sleeve-sombras"]
};
export const FREE_COSMETICS: readonly CosmeticItem[] = Object.entries(originalFreeItems)
	.flatMap(([category, ids]) => ids.map(item_id => ({ item_id, category, free_for_all: true })));

export function parseAccessToken(value: unknown): string | null {
	if (value === undefined || value === null || value === "") return null;
	if (typeof value !== "string" || value.length > 8192 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value)) {
		throw new Error("Sessao invalida. Entre novamente na conta.");
	}
	return value;
}

export async function resolveInventory(value?: unknown): Promise<InventoryContext> {
	const accessToken = parseAccessToken(value);
	await requireAccountsRelease(accessToken);
	const enabled = process.env.MYTRAGOR_INVENTORY_ENABLED || "false";
	if (enabled !== "true" && enabled !== "false") throw new Error("MYTRAGOR_INVENTORY_ENABLED deve ser true ou false.");
	// Compatibility mode is a fixed grant for the original free items, not the art catalog.
	if (!accessToken && enabled === "false") return { accessToken, items: FREE_COSMETICS };
	const { url, key } = supabaseConfig();
	const headers: Record<string, string> = { apikey: key, "Content-Type": "application/json" };
	if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
	if (accessToken) {
		const response = await fetch(`${url}/auth/v1/user`, { headers, signal: AbortSignal.timeout(10000) });
		if (!response.ok) throw new Error("Nao foi possivel validar a sessao. Entre novamente na sala.");
		const user: unknown = await response.json();
		if (!user || typeof user !== "object" || !("id" in user) || typeof user.id !== "string" || !user.id
			|| ("is_anonymous" in user && user.is_anonymous === true)) {
			throw new Error("Resposta de autenticacao invalida.");
		}
	}
	if (enabled === "false") return { accessToken, items: FREE_COSMETICS };
	const items: CosmeticItem[] = [];
	for (let offset = 0; ; offset += 200) {
		const response = await fetch(`${url}/rest/v1/rpc/mytragor_inventory?limit=200&offset=${offset}`, {
			method: "POST", headers, body: "{}", signal: AbortSignal.timeout(10000)
		});
		if (!response.ok) throw new Error("Nao foi possivel verificar o inventario. A partida nao foi iniciada.");
		const rows: unknown = await response.json();
		if (!Array.isArray(rows)) throw new Error("Resposta de inventario invalida.");
		for (const row of rows) {
			if (!row || typeof row !== "object" || typeof row.item_id !== "string"
				|| typeof row.category !== "string" || typeof row.free_for_all !== "boolean") {
				throw new Error("Item de inventario invalido.");
			}
			items.push({ item_id: row.item_id, category: row.category, free_for_all: row.free_for_all });
		}
		if (rows.length < 200) return { accessToken, items };
	}
}

export function requireCosmetic(items: readonly CosmeticItem[], category: string, value: unknown): void {
	if (value === null || value === undefined || value === "") return;
	if (typeof value !== "string" || !items.some(item => item.category === category && item.item_id === value)) {
		throw new Error("Cosmetico indisponivel para esta conta. Reabra o baralho e escolha um item do seu inventario.");
	}
}

function requireDeckCosmetics(items: readonly CosmeticItem[], value: unknown): void {
	if (value === null || value === undefined) return;
	if (typeof value !== "object" || Array.isArray(value)) throw new Error("Baralho invalido.");
	const accessories: unknown = "accessories" in value ? value.accessories : undefined;
	if (accessories !== null && accessories !== undefined && (typeof accessories !== "object" || Array.isArray(accessories))) {
		throw new Error("Acessorios invalidos.");
	}
	for (const category of ["playmat", "sleeve"]) {
		requireCosmetic(items, category, accessories && category in accessories ? Reflect.get(accessories, category) : undefined);
		requireCosmetic(items, category, Reflect.get(value, `${category}Id`));
	}
}

type MatchInventoryOptions = {
	p1?: unknown; p2?: unknown; bot?: unknown;
	inventoryTokens?: { p1?: unknown; p2?: unknown };
	seatReservations?: { slot?: string; avatarId?: unknown }[];
	seatReservation?: { avatarId?: unknown };
};

export async function validateMatchInventory(options: MatchInventoryOptions, solo = false) {
	const p1 = await resolveInventory(options.inventoryTokens?.p1);
	const p2 = solo ? p1 : await resolveInventory(options.inventoryTokens?.p2);
	requireDeckCosmetics(p1.items, options.p1);
	requireDeckCosmetics(p2.items, options.p2);
	if (solo) {
		requireDeckCosmetics(p1.items, options.bot);
		requireCosmetic(p1.items, "icon", options.seatReservation?.avatarId);
	} else {
		for (const seat of options.seatReservations || []) requireCosmetic(seat.slot === "p2" ? p2.items : p1.items, "icon", seat.avatarId);
	}
	return { p1, p2 };
}
