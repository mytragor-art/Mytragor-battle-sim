import * as Colyseus from "colyseus.js";
import type { CombatPresentation } from "../animations/combatPresentation";
import { accountAccessToken } from "../account/runtime";

export type MpConfig = { endpoint: string };

export type LobbyHandlers = {
	onAssignSlot?: (msg: any) => void;
	onLobbyState?: (msg: any) => void;
	onStartMatch?: (msg: any) => void;
	onLeave?: (code: number) => void;
	onError?: (msg: any) => void;
};

export type MatchHandlers = {
	presentation?: CombatPresentation;
	onAssignSlot?: (msg: any) => void;
	onStateSync?: (state: any) => void;
	onCardPlayed?: (msg: any) => void;
	onEffectChoice?: (msg: any) => void;
	onRevealTopCard?: (msg: any) => void;
	onHandAddition?: (msg: { ownerSlot: "p1" | "p2"; sourceCardId: string; cardId: string }) => void;
	onOpponentReconnecting?: (msg: any) => void;
	onOpponentReconnected?: (msg: any) => void;
	onError?: (msg: any) => void;
	onLeave?: (code: number) => void;
	onLog?: (name: string, msg: any) => void;
};

export async function connectClient(endpoint: string): Promise<Colyseus.Client> {
	const config: MpConfig = { endpoint };
	return new Colyseus.Client(config.endpoint);
}

export async function joinOrCreateLobby(client: Colyseus.Client, roomId?: string, forceCreate = false): Promise<Colyseus.Room> {
	const auth = { accessToken: await accountAccessToken() };
	if (forceCreate) return client.create("lobby", auth);
	if (!roomId) return client.joinOrCreate("lobby", { queue: "public", ...auth });
	return client.joinById(roomId, auth);
}

export async function createPrivateLobby(client: Colyseus.Client, privateCode: string): Promise<Colyseus.Room> {
	return client.create("private_lobby", { queue: "private", privateCode, accessToken: await accountAccessToken() });
}

export async function joinPrivateLobby(client: Colyseus.Client, privateCode: string): Promise<Colyseus.Room> {
	return client.join("private_lobby", { queue: "private", privateCode, accessToken: await accountAccessToken() });
}

export async function joinOrCreateNamedRoom(client: Colyseus.Client, roomName: string, roomId?: string, forceCreate = false): Promise<Colyseus.Room> {
	const auth = { accessToken: await accountAccessToken() };
	if (forceCreate || !roomId) return client.create(roomName, auth);
	return client.joinById(roomId, auth);
}

export async function joinMatchById(client: Colyseus.Client, matchRoomId: string, options?: Record<string, unknown>): Promise<Colyseus.Room> {
	return client.joinById(matchRoomId, options);
}

export async function resolveSpectatorRoomId(endpoint: string, matchRoomId: string): Promise<string> {
	const normalizedEndpoint = String(endpoint || "").trim();
	const httpEndpoint = normalizedEndpoint.replace(/^ws/i, "http").replace(/\/+$/, "");
	const response = await fetch(`${httpEndpoint}/matches/${encodeURIComponent(matchRoomId)}/spectator`);
	if (!response.ok) {
		throw new Error(`spectator_room_lookup_failed:${response.status}`);
	}
	const payload = await response.json();
	const spectatorRoomId = String(payload?.spectatorRoomId || "").trim();
	if (!spectatorRoomId) throw new Error("spectator_room_lookup_empty");
	return spectatorRoomId;
}

export function bindLobbyHandlers(room: Colyseus.Room, handlers: LobbyHandlers) {
	room.onMessage("assign_slot", (msg: any) => handlers.onAssignSlot?.(msg));
	room.onMessage("lobby_state", (msg: any) => handlers.onLobbyState?.(msg));
	room.onMessage("start_match", (msg: any) => handlers.onStartMatch?.(msg));
	room.onMessage("error", (msg: any) => handlers.onError?.(msg));
	room.onLeave((code) => handlers.onLeave?.(code));
}

export function bindMatchHandlers(room: Colyseus.Room, handlers: MatchHandlers) {
	for (const name of ["attack_declared", "attack_redirected", "attack_cancelled"]) {
		room.onMessage(name, (msg: unknown) => {
			handlers.presentation?.event(name, msg);
			handlers.onLog?.(name.toUpperCase(), msg);
		});
	}
	room.onMessage("assign_slot", (msg: any) => handlers.onAssignSlot?.(msg));
	room.onMessage("card_played", (msg: any) => handlers.onCardPlayed?.(msg));
	room.onMessage("phase_changed", (msg: any) => handlers.onLog?.("PHASE_CHANGED", msg));
	room.onMessage("turn_start", (msg: any) => handlers.onLog?.("TURN_START", msg));
	room.onMessage("mulligan_resolved", (msg: any) => handlers.onLog?.("MULLIGAN_RESOLVED", msg));
	room.onMessage("deck_action", (msg: any) => handlers.onLog?.("DECK_ACTION", msg));
	room.onMessage("attack_resolved", (msg: any) => {
		handlers.presentation?.event("attack_resolved", msg);
		handlers.onLog?.("ATTACK_RESOLVED", msg);
	});
	room.onMessage("match_ended", (msg: any) => {
		if (handlers.presentation) handlers.presentation.finish(() => handlers.onLog?.("MATCH_ENDED", msg));
		else handlers.onLog?.("MATCH_ENDED", msg);
	});
	room.onMessage("effect_log", (msg: any) => handlers.onLog?.("EFFECT", msg));
	room.onMessage("effect_choice_required", (msg: any) => {
		handlers.presentation?.reaction();
		handlers.onEffectChoice?.(msg);
	});
	room.onMessage("revealed_top_card", (msg: any) => handlers.onRevealTopCard?.(msg));
	room.onMessage("revealed_hand_addition", msg => handlers.onHandAddition?.(msg));
	room.onMessage("opponent_reconnecting", (msg: any) => handlers.onOpponentReconnecting?.(msg));
	room.onMessage("opponent_reconnected", (msg: any) => handlers.onOpponentReconnected?.(msg));
	room.onMessage("choice_waiting", (msg: any) => {
		handlers.presentation?.reaction();
		handlers.onLog?.("CHOICE_WAITING", msg);
	});
	room.onMessage("choice_waiting_end", (msg: any) => handlers.onLog?.("CHOICE_WAITING_END", msg));
	room.onMessage("error", (msg: any) => handlers.onError?.(msg));
	const sync = (state: any) => {
		if (handlers.presentation) handlers.presentation.sync(() => handlers.onStateSync?.(state), state?.publicAttack);
		else handlers.onStateSync?.(state);
	};
	room.onStateChange(sync);
	if ("state" in room && room.state) sync(room.state);
	room.onLeave((code) => {
		handlers.presentation?.reset();
		handlers.onLeave?.(code);
	});
}
