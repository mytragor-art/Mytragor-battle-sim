/* Responsibility: lobby-only room (deck/leader/ready), creates MatchRoom and emits start_match. */

import { randomUUID } from "crypto";
import { Room, Client, matchMaker } from "colyseus";
import { LobbyState, LobbyPlayer, type Slot } from "./schema/LobbyState";
import { parseAccessToken, requireCosmetic, resolveInventory, type InventoryContext } from "../inventory";

function normalizePrivateCode(value: unknown) {
	return String(value || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
}

export class LobbyRoom extends Room<LobbyState> {
	maxClients = 2;
	private selectedDeckBySession = new Map<string, { deckId: string; leaderId: string; cards: string[]; accessories?: { sleeve?: string; playmat?: string } }>();
	private queue = "public";
	private privateCode = "";
	private inventoryBySession = new Map<string, InventoryContext>();

	onAuth(_client: Client, options: { accessToken?: unknown }) {
		return resolveInventory(options?.accessToken);
	}

	private sanitizeDisplayName(name: unknown): string {
		return String(name || "").trim().slice(0, 18);
	}

	onCreate(options: any) {
		this.queue = options?.queue === "private" ? "private" : "public";
		this.privateCode = this.queue === "private" ? normalizePrivateCode(options?.privateCode) : "";
		this.setState(new LobbyState());
		this.setMetadata({
			title: String(options?.title || (this.queue === "private" ? `Sala privada ${this.privateCode || "Mytragor"}` : "Desafio Mytragor")),
			deckName: String(options?.deckName || ""),
			leaderId: String(options?.leaderId || ""),
			queue: this.queue,
			privateCode: this.privateCode
		});

		this.onMessage("choose_deck", (client, msg: { deckId?: string; leaderId?: string; cards?: string[]; accessories?: { sleeve?: string; playmat?: string } }) => {
			const p = this.state.players.get(client.sessionId);
			if (!p || this.state.phase !== "LOBBY") return;
			p.deckId = String(msg?.deckId || "");
			p.leaderId = String(msg?.leaderId || p.leaderId || "");

			const cards = Array.isArray(msg?.cards) ? msg!.cards!.map((c) => String(c)).filter(Boolean) : [];
			this.selectedDeckBySession.set(client.sessionId, {
				deckId: p.deckId,
				leaderId: p.leaderId,
				cards,
				accessories: msg?.accessories ? {
					sleeve: String(msg.accessories.sleeve || "").trim() || undefined,
					playmat: String(msg.accessories.playmat || "").trim() || undefined
				} : undefined
			});

			p.ready = false;
			this.refreshMetadata();
			this.broadcastLobby();
		});

		this.onMessage("choose_leader", (client, msg: { leaderId?: string }) => {
			const p = this.state.players.get(client.sessionId);
			if (!p || this.state.phase !== "LOBBY") return;
			p.leaderId = String(msg?.leaderId || "");
			p.ready = false;
			this.refreshMetadata();
			this.broadcastLobby();
		});

		this.onMessage("ready", (client, msg: { ready?: boolean; accessToken?: unknown }) => {
			const p = this.state.players.get(client.sessionId);
			if (!p || this.state.phase !== "LOBBY") return;
			if ("accessToken" in (msg || {})) {
				try {
					const current = this.inventoryBySession.get(client.sessionId);
					if (!current) throw new Error("Reentre na sala para carregar seu inventario.");
					this.inventoryBySession.set(client.sessionId, { ...current, accessToken: parseAccessToken(msg.accessToken) });
				} catch (error) {
					p.ready = false;
					client.send("error", { message: error instanceof Error ? error.message : "Sessao invalida." });
					this.broadcastLobby();
					return;
				}
			}

			const wantReady = !!msg?.ready;
			const canReady = p.deckId.length > 0 && p.leaderId.length > 0;
			p.ready = wantReady && canReady;

			this.broadcastLobby();
			void this.tryStartMatch();
		});

		this.onMessage("set_name", (client, msg: { name?: string; avatarId?: string }) => {
			const p = this.state.players.get(client.sessionId);
			if (!p) return;
			try {
				requireCosmetic(this.inventoryBySession.get(client.sessionId)?.items || [], "icon", msg?.avatarId);
			} catch (error) {
				client.send("error", { message: error instanceof Error ? error.message : "Icone indisponivel." });
				return;
			}
			p.displayName = this.sanitizeDisplayName(msg?.name);
			p.avatarId = String(msg?.avatarId || "");
			this.refreshMetadata();
			this.broadcastLobby();
		});
	}

	onJoin(client: Client, _options?: unknown, auth?: InventoryContext) {
		if (!auth) throw new Error("Inventario da sessao nao verificado.");
		this.inventoryBySession.set(client.sessionId, auth);
		const slot = this.assignSlot();
		const lp = new LobbyPlayer();
		lp.sessionId = client.sessionId;
		lp.slot = slot;
		this.state.players.set(client.sessionId, lp);
		this.refreshMetadata();

		client.send("assign_slot", { slot, sessionId: client.sessionId });
		this.broadcastLobby();
	}

	onLeave(client: Client) {
		this.inventoryBySession.delete(client.sessionId);
		this.state.players.delete(client.sessionId);
		this.selectedDeckBySession.delete(client.sessionId);
		this.state.phase = "LOBBY";
		this.refreshMetadata();
		this.broadcastLobby();
	}

	private refreshMetadata() {
		const p1 = this.findBySlot("p1");
		const titleBase = this.queue === "private"
			? `Sala privada ${this.privateCode || "Mytragor"}`
			: p1?.displayName ? `Desafio de ${p1.displayName}` : "Desafio Mytragor";
		this.setMetadata({
			title: titleBase,
			deckName: String(p1?.deckId || ""),
			leaderId: String(p1?.leaderId || ""),
			queue: this.queue,
			privateCode: this.privateCode
		});
	}

	private assignSlot(): Slot {
		const taken = new Set<Slot>();
		for (const p of this.state.players.values()) taken.add(p.slot);
		return taken.has("p1") ? "p2" : "p1";
	}

	private broadcastLobby() {
		const players = [...this.state.players.values()].map((p) => ({
			slot: p.slot,
			displayName: p.displayName,
			avatarId: p.avatarId,
			deckId: p.deckId,
			leaderId: p.leaderId,
			ready: p.ready
		}));

		this.broadcast("lobby_state", {
			phase: this.state.phase,
			players,
			seq: ++this.state.seq
		});
	}

	private findBySlot(slot: Slot) {
		for (const p of this.state.players.values()) if (p.slot === slot) return p;
		return null;
	}

	private async tryStartMatch() {
		if (this.state.phase !== "LOBBY") return;
		if (this.clients.length < 2) return;

		const p1 = this.findBySlot("p1");
		const p2 = this.findBySlot("p2");
		if (!p1 || !p2) return;

		const bothReady =
			p1.ready &&
			p2.ready &&
			p1.deckId.length > 0 &&
			p2.deckId.length > 0 &&
			p1.leaderId.length > 0 &&
			p2.leaderId.length > 0;

		if (!bothReady) return;

		this.state.phase = "STARTING";
		this.broadcastLobby();
		this.lock();

		const p1Deck = this.selectedDeckBySession.get(p1.sessionId);
		const p2Deck = this.selectedDeckBySession.get(p2.sessionId);
		const starterSlot: Slot = Math.random() < 0.5 ? "p1" : "p2";
		const seatReservations = [
			{
				joinToken: randomUUID(),
				lobbySessionId: p1.sessionId,
				slot: "p1" as Slot,
				displayName: p1.displayName,
				avatarId: p1.avatarId
			},
			{
				joinToken: randomUUID(),
				lobbySessionId: p2.sessionId,
				slot: "p2" as Slot,
				displayName: p2.displayName,
				avatarId: p2.avatarId
			}
		];

		let matchRoom: Awaited<ReturnType<typeof matchMaker.createRoom>>;
		try {
			matchRoom = await matchMaker.createRoom("match", {
			inventoryTokens: {
				p1: this.inventoryBySession.get(p1.sessionId)?.accessToken,
				p2: this.inventoryBySession.get(p2.sessionId)?.accessToken
			},
			p1: {
				deckId: p1.deckId,
				leaderId: p1.leaderId,
				cards: p1Deck?.cards || [],
				accessories: p1Deck?.accessories || {}
			},
			p2: {
				deckId: p2.deckId,
				leaderId: p2.leaderId,
				cards: p2Deck?.cards || [],
				accessories: p2Deck?.accessories || {}
			},
			starterSlot,
			seatReservations
		});
		} catch (error) {
			this.state.phase = "LOBBY";
			p1.ready = p2.ready = false;
			this.unlock();
			this.broadcastLobby();
			console.error("Mytragor inventario: partida recusada.", error instanceof Error ? error.message : "Erro desconhecido");
			this.broadcast("error", { message: error instanceof Error ? error.message : "Nao foi possivel verificar os acessorios." });
			return;
		}

		const spectatorRoom = await matchMaker.createRoom("spectator", {
			matchRoomId: matchRoom.roomId
		});

		for (const reservation of seatReservations) {
			const targetClient = this.clients.find((client) => client.sessionId === reservation.lobbySessionId);
			if (!targetClient) continue;
			targetClient.send("start_match", {
				matchRoomId: matchRoom.roomId,
				spectatorRoomId: spectatorRoom.roomId,
				joinToken: reservation.joinToken,
				slot: reservation.slot,
				starterSlot
			});
		}

		this.disconnect();
	}
}
