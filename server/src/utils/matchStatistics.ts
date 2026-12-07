import fs from "fs/promises";
import path from "path";
import { randomUUID } from "crypto";
import { getCardLookupEntries } from "../game/cardCatalog";
import { supabaseConfig } from "../features";
import { createUsageRecorder, usageCard, usageStats } from "./usageStats";
import { publicUsageSnapshot } from "./publicUsageStats";

type Slot = "p1" | "p2";
type Mode = "pvp" | "solo";
type PublicMode = Mode | "ai" | "all";
type StatCard = { id: string; name: string; copies: number; plays: number };
type StatPlayer = { leader_id: string; leader_name: string; cards: StatCard[] };
export type MatchStatistic = {
	id: string; mode: Mode; started_at: string; ended_at: string | null;
	status: "active" | "completed" | "abandoned"; winner: Slot | "draw" | null;
	reason: string | null; turns: number; p1: StatPlayer; p2: StatPlayer;
};
type GameForStatistics = {
	turn: number;
	p1: { leaderId: string; hand: Iterable<string>; deck: Iterable<string> };
	p2: { leaderId: string; hand: Iterable<string>; deck: Iterable<string> };
};
type CatalogEntry = { id: string; name: string; kind: string; aliases: string[] };
type PublicStats = ReturnType<typeof publicUsageSnapshot>;
export type StatisticsRemote = {
	syncCatalog(catalog: CatalogEntry[]): Promise<void>;
	record(document: MatchStatistic): Promise<void>;
	snapshot(mode: PublicMode, days: number): Promise<PublicStats>;
};

function object(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validDocument(value: unknown): value is MatchStatistic {
	if (!object(value) || typeof value.id !== "string" || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value.id)
		|| !["pvp", "solo"].includes(String(value.mode))
		|| typeof value.started_at !== "string" || !Number.isFinite(Date.parse(value.started_at))
		|| !(value.ended_at === null || typeof value.ended_at === "string" && Number.isFinite(Date.parse(value.ended_at)))
		|| !["active", "completed", "abandoned"].includes(String(value.status))
		|| !(value.winner === null || value.winner === "p1" || value.winner === "p2" || value.winner === "draw")
		|| !(value.reason === null || typeof value.reason === "string" && value.reason.length >= 1 && value.reason.length <= 80)
		|| !Number.isSafeInteger(value.turns) || Number(value.turns) < 0 || Number(value.turns) > 1000000
		|| Object.keys(value).some(key => !["id","mode","started_at","ended_at","status","winner","reason","turns","p1","p2"].includes(key))) return false;
	if (value.ended_at !== null && Date.parse(value.ended_at) < Date.parse(value.started_at)) return false;
	if (value.status === "active" ? value.ended_at !== null || value.winner !== null || value.reason !== null
		: value.ended_at === null || value.reason === null || (value.status === "completed" ? value.winner === null : value.winner !== null)) return false;
	return [value.p1, value.p2].every(player => object(player)
		&& typeof player.leader_id === "string" && typeof player.leader_name === "string"
		&& /^c_[a-z0-9]+$/.test(player.leader_id) && player.leader_name.length >= 1 && player.leader_name.length <= 200
		&& Object.keys(player).every(key => ["leader_id","leader_name","cards"].includes(key))
		&& Array.isArray(player.cards) && player.cards.length <= 256 && player.cards.every(card => object(card)
			&& typeof card.id === "string" && typeof card.name === "string"
			&& /^c_[a-z0-9]+$/.test(card.id) && card.name.length >= 1 && card.name.length <= 200
			&& Number.isSafeInteger(card.copies) && Number(card.copies) >= 0 && Number(card.copies) <= 100
			&& Number.isSafeInteger(card.plays) && Number(card.plays) >= 0 && Number(card.plays) <= 1000000
			&& Object.keys(card).every(key => ["id","name","copies","plays"].includes(key)))
		&& player.cards.reduce((total, card) => total + card.copies, 0) <= 100
		&& new Set(player.cards.map(card => card.id)).size === player.cards.length);
}

export function statisticsCatalog(): CatalogEntry[] {
	const entries = new Map<string, CatalogEntry>();
	for (const { alias, card } of getCardLookupEntries()) {
		const normalized = usageCard(card.name);
		if (!normalized || normalized.name !== card.name) throw new Error("Ambiguous statistics card identity.");
		let entry = entries.get(normalized.key);
		if (!entry) {
			entry = { id: normalized.key, name: card.name, kind: card.kind || "", aliases: [] };
			entries.set(entry.id, entry);
		}
		if (entry.name !== card.name) throw new Error("Duplicate statistics card identity.");
		entry.aliases.push(alias);
	}
	if (!entries.size) throw new Error("Statistics card catalog is empty.");
	return [...entries.values()];
}

export function supabaseStatisticsRemote(): StatisticsRemote {
	const { url, key } = supabaseConfig();
	const secret = process.env.SUPABASE_STATS_SECRET_KEY?.trim();
	if (!secret?.startsWith("sb_secret_")) throw new Error("Configure SUPABASE_STATS_SECRET_KEY only on the backend.");
	const secretKey = secret;
	async function rpc(name: string, body: Record<string, unknown>, privileged: boolean): Promise<unknown> {
		const response = await fetch(`${url}/rest/v1/rpc/${name}`, {
			method: "POST", headers: { apikey: privileged ? secretKey : key, "Content-Type": "application/json" },
			body: JSON.stringify(body), signal: AbortSignal.timeout(10000)
		});
		if (!response.ok) throw new Error(`Statistics RPC ${name}: HTTP ${response.status}`);
		if (name !== "mytragor_public_usage_stats") return null;
		return response.json();
	}
	return {
		async syncCatalog(catalog) { await rpc("mytragor_stats_sync_catalog", { p_catalog: catalog }, true); },
		async record(document) { await rpc("mytragor_stats_record", { p_match: document }, true); },
		async snapshot(mode, days) {
			const data = await rpc("mytragor_public_usage_stats", { p_mode: mode, p_days: days }, false);
			if (!object(data) || data.mode !== mode || data.days !== days || typeof data.updatedAt !== "string"
				|| !Number.isFinite(Date.parse(data.updatedAt)) || typeof data.empty !== "boolean") {
				throw new Error("Invalid public database statistics.");
			}
			const names = (value: unknown) => {
				if (!Array.isArray(value) || value.length > 10 || value.some(row => !object(row) || typeof row.name !== "string")) {
					throw new Error("Invalid public statistics ranking.");
				}
				return value.map(row => ({ name: String(row.name) }));
			};
			return {
				updatedAt: data.updatedAt, mode, days, empty: data.empty,
				storage: { persistentConfigured: true, healthy: true },
				leaders: names(data.leaders), cards: names(data.cards), cardsByPlays: names(data.cardsByPlays)
			};
		}
	};
}

export class DatabaseStatistics {
	private pending = new Map<string, MatchStatistic>();
	private writing: Promise<boolean> = Promise.resolve(true);
	private persisting: Promise<void> = Promise.resolve();
	private catalogReady = false;
	private persistenceBlocked = false;
	private retry: NodeJS.Timeout | null = null;
	private stopped = false;
	healthy = true;
	constructor(private file: string, private remote: StatisticsRemote) {}

	async initialize(): Promise<boolean> {
		try {
			const stored: unknown = JSON.parse(await fs.readFile(this.file, "utf8"));
			if (!object(stored) || stored.version !== 1 || !Array.isArray(stored.entries) || !stored.entries.every(validDocument)) {
				throw new Error("Invalid statistics outbox; existing file preserved.");
			}
			for (const document of stored.entries) this.pending.set(document.id, document);
		} catch (error) {
			if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) {
				this.persistenceBlocked = true;
				this.healthy = false;
				console.error("[database-stats] Could not restore outbox; existing file preserved.", error);
				return false;
			}
		}
		return this.flush();
	}

	enqueue(document: MatchStatistic): void {
		if (!validDocument(document)) throw new Error("Invalid server statistics document.");
		this.pending.set(document.id, structuredClone(document));
		void this.persist().catch(error => {
			this.healthy = false;
			console.error("[database-stats] Could not persist the latest event locally; retained in memory.", error);
		});
		void this.flush();
	}

	private persist(): Promise<void> {
		const contents = JSON.stringify({ version: 1, entries: [...this.pending.values()] });
		const task = this.persisting.then(async () => {
			if (this.persistenceBlocked) throw new Error("Statistics outbox is blocked; repair the preserved file and restart.");
			await fs.mkdir(path.dirname(this.file), { recursive: true });
			await fs.writeFile(`${this.file}.tmp`, contents, "utf8");
			await fs.rename(`${this.file}.tmp`, this.file);
		});
		this.persisting = task.catch(error => {
			this.healthy = false;
			console.error("[database-stats] Local outbox write failed.", error);
		});
		return task;
	}

	flush(): Promise<boolean> {
		this.writing = this.writing.then(async () => {
			try {
				const batch = [...this.pending];
				await this.persist();
				if (!this.catalogReady) {
					await this.remote.syncCatalog(statisticsCatalog());
					this.catalogReady = true;
				}
				for (const [id, document] of batch) {
					await this.remote.record(document);
					if (this.pending.get(id) === document) this.pending.delete(id);
				}
				await this.persist();
				this.healthy = true;
				return true;
			} catch (error) {
				this.healthy = false;
				console.error("[database-stats] Persistence failed; unconfirmed records retained for retry.", error);
				if (!this.stopped && !this.retry) {
					this.retry = setTimeout(() => { this.retry = null; void this.flush(); }, 15000);
					this.retry.unref();
				}
				return false;
			}
		});
		return this.writing;
	}

	async snapshot(mode: PublicMode, days: number): Promise<PublicStats> {
		const data = await this.remote.snapshot(mode, days);
		return { ...data, storage: { persistentConfigured: true, healthy: this.healthy } };
	}

	close(): Promise<boolean> {
		this.stopped = true;
		if (this.retry) clearTimeout(this.retry);
		this.retry = null;
		return this.flush();
	}
}

export class MatchStatisticsRecorder {
	private document: MatchStatistic | null = null;
	private lastPlaySeq = -1;
	private failed = false;
	constructor(private mode: Mode, private store: Pick<DatabaseStatistics, "enqueue">, private now = () => new Date()) {}

	record(event: string, value: unknown, game: GameForStatistics): void {
		if (this.failed) return;
		try {
			const payload = object(value) ? value : {};
			if (event === "mulligan_start" && !this.document) {
				const player = (slot: Slot): StatPlayer => {
					const source = game[slot];
					const leader = usageCard(source.leaderId);
					if (!leader || !["leader", "chosen"].includes(leader.kind || "")) throw new Error("Invalid statistics leader.");
					const cards = new Map<string, StatCard>();
					const initial = [...source.hand, ...source.deck];
					if (initial.length > 100) throw new Error("Initial statistics deck exceeds supported size.");
					for (const id of initial) {
						const card = usageCard(id);
						if (!card) throw new Error("Unknown card in initial statistics snapshot.");
						if (["leader","chosen","fragment"].includes(card.kind || "") || /\/tokens\//i.test(card.img)) continue;
						const counter = cards.get(card.key) || { id: card.key, name: card.name, copies: 0, plays: 0 };
						counter.copies++;
						cards.set(card.key, counter);
					}
					return { leader_id: leader.key, leader_name: leader.name, cards: [...cards.values()] };
				};
				this.document = {
					id: randomUUID(), mode: this.mode, started_at: this.now().toISOString(), ended_at: null,
					status: "active", winner: null, reason: null, turns: game.turn,
					p1: player("p1"), p2: player("p2")
				};
				this.store.enqueue(this.document);
			}
			const document = this.document;
			if (!document || document.status !== "active") return;
			document.turns = game.turn;
			if (event === "card_played" && payload.fromHand === true && (payload.slot === "p1" || payload.slot === "p2")
				&& typeof payload.seq === "number" && Number.isInteger(payload.seq) && payload.seq > this.lastPlaySeq) {
				this.lastPlaySeq = payload.seq;
				const card = usageCard(String(payload.cardId || ""));
				if (!card) throw new Error("Unknown resolved statistics card.");
				if (!["leader","chosen","fragment"].includes(card.kind || "") && !/\/tokens\//i.test(card.img)) {
					const cards = document[payload.slot].cards;
					let counter = cards.find(row => row.id === card.key);
					if (!counter) { counter = { id: card.key, name: card.name, copies: 0, plays: 0 }; cards.push(counter); }
					counter.plays++;
				}
			}
			if (event === "match_ended") {
				if (payload.winner !== "p1" && payload.winner !== "p2" && payload.winner !== "draw") throw new Error("Invalid authoritative match result.");
				document.status = "completed";
				document.winner = payload.winner;
				document.reason = typeof payload.reason === "string" ? payload.reason : "engine";
				document.ended_at = this.now().toISOString();
				document.turns = game.turn;
				this.store.enqueue(document);
			}
		} catch (error) {
			this.failed = true;
			console.error("[database-stats] Room statistics disabled; gameplay continues.", error);
		}
	}

	dispose(): void {
		if (!this.document || this.document.status !== "active") return;
		try {
			this.document.status = "abandoned";
			this.document.ended_at = this.now().toISOString();
			this.document.reason = "room_disposed";
			this.store.enqueue(this.document);
		} catch (error) {
			console.error("[database-stats] Could not record room disposal; gameplay continues.", error);
		}
	}
}

function backend(): "file" | "supabase" {
	const value = process.env.MYTRAGOR_STATS_BACKEND || "file";
	if (value !== "file" && value !== "supabase") throw new Error("MYTRAGOR_STATS_BACKEND must be file or supabase.");
	return value;
}
let database: DatabaseStatistics | null = null;
function databaseStore(): DatabaseStatistics {
	if (!database) {
		const volume = process.env.RAILWAY_VOLUME_MOUNT_PATH;
		const file = process.env.STATS_OUTBOX_FILE || path.resolve(volume || path.join(process.cwd(), ".data"), "match-stats-outbox.json");
		database = new DatabaseStatistics(file, supabaseStatisticsRemote());
	}
	return database;
}

export function createMatchStatistics(mode: Mode) {
	if (backend() === "file") return { record: createUsageRecorder(mode), dispose() {} };
	return new MatchStatisticsRecorder(mode, databaseStore());
}

export const statistics = {
	async initialize() { if (backend() === "file") await usageStats.initialize(); else await databaseStore().initialize(); },
	async snapshot(mode: PublicMode, days: number): Promise<PublicStats> {
		return backend() === "file" ? publicUsageSnapshot(usageStats.snapshot(mode, days)) : databaseStore().snapshot(mode, days);
	},
	async flush() { if (backend() === "file") await usageStats.flush(); else await databaseStore().close(); }
};
